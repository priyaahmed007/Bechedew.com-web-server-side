import { Router } from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../middlewares/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { uploadTicket } from "../utils/documents.js";

const router = Router();

router.get("/seller-application", requireRole("user", "seller"), async (req, res) => {
  const data = await req.db.collection("sellerApplications").findOne(
    { userId: req.user._id }, { sort: { createdAt: -1 }, projection: { status: 1, businessName: 1 } },
  );
  res.json({ success: true, data });
});

router.get("/upload-ticket", requireRole("user"), (req, res) => {
  res.json({ success: true, ...uploadTicket() });
});

router.post("/seller-application", requireRole("user"), async (req, res) => {
  const { businessName, businessDescription, publicId, format } = req.body ?? {};
  if (![businessName, businessDescription].every((value) => String(value ?? "").trim())) throw new ApiError(400, "Fill in every field");
  // The NID or document is optional, but a half-uploaded one is not allowed
  const hasDocument = Boolean(String(publicId ?? "").trim());
  if (hasDocument && (!/^[\w/-]+$/.test(publicId) || !["jpg", "png", "pdf", "webp"].includes(format))) throw new ApiError(400, "Upload your NID or document");

  const applications = req.db.collection("sellerApplications");
  if (await applications.findOne({ userId: req.user._id, status: "pending" })) throw new ApiError(409, "Your application is already waiting");
  await applications.insertOne({
    userId: req.user._id, businessName: String(businessName).trim(), businessDescription: String(businessDescription).trim(),
    nidOrDocument: hasDocument ? { publicId, format } : null, status: "pending", createdAt: new Date(),
  });
  res.status(201).json({ success: true });
});

router.post("/reviews", requireRole("user", "seller"), async (req, res) => {
  const { orderId, rating, comment } = req.body ?? {};
  if (!ObjectId.isValid(orderId) || !Number.isInteger(rating) || rating < 1 || rating > 5 || !String(comment ?? "").trim()) {
    throw new ApiError(400, "Choose a rating and write a comment");
  }
  const order = await req.db.collection("orders").findOne({ _id: new ObjectId(orderId), buyerId: req.user._id, status: "delivered" });
  if (!order) throw new ApiError(403, "You can only review your delivered orders");

  const reviews = req.db.collection("reviews");
  await reviews.createIndex({ orderId: 1 }, { unique: true });
  try {
    await reviews.insertOne({
      orderId: order._id, reviewerId: req.user._id, sellerId: order.sellerId, listingId: order.listingId,
      rating, comment: String(comment).trim().slice(0, 500), createdAt: new Date(),
    });
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, "You already reviewed this order");
    throw error;
  }
  res.status(201).json({ success: true });
});

router.get("/testimonials", async (req, res) => {
  const rows = await req.db.collection("reviews").aggregate([
    { $match: { rating: { $gte: 4 } } }, { $sort: { createdAt: -1 } }, { $limit: 3 },
    { $lookup: { from: "users", localField: "reviewerId", foreignField: "_id", as: "reviewer" } },
  ]).toArray();
  res.json({ data: rows.map((item) => ({ _id: item._id, name: item.reviewer[0]?.name ?? "Buyer", rating: item.rating, comment: item.comment })) });
});

const buyers = requireRole("user", "seller");

router.get("/wishlist", buyers, async (req, res) => {
  const data = await req.db.collection("listings").aggregate([
    { $match: { _id: { $in: req.user.wishlist ?? [] }, status: { $in: ["approved", "active"] } } },
    { $lookup: { from: "categories", localField: "categoryId", foreignField: "_id", as: "category" } },
    { $addFields: { categoryName: { $first: "$category.name" } } },
    { $project: { category: 0 } },
  ]).toArray();
  res.json({ success: true, data });
});

router.post("/wishlist/:id", buyers, async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) throw new ApiError(404, "Listing not found");
  const id = new ObjectId(req.params.id);
  const saved = !(req.user.wishlist ?? []).some((item) => item.equals(id));
  await req.db.collection("users").updateOne({ _id: req.user._id }, saved ? { $addToSet: { wishlist: id } } : { $pull: { wishlist: id } });
  res.json({ success: true, saved });
});

router.get("/notifications", requireRole("user", "seller"), async (req, res) => {
  const data = await req.db.collection("notifications").find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(30).toArray();
  await req.db.collection("notifications").updateMany({ userId: req.user._id, read: false }, { $set: { read: true } });
  res.json({ success: true, data: data.map((item) => ({ _id: item._id, message: item.message, read: item.read, date: new Date(item.createdAt).toLocaleString("en-GB") })) });
});

router.get("/my-reviews", buyers, async (req, res) => {
  const rows = await req.db.collection("reviews").aggregate([
    { $match: { reviewerId: req.user._id } }, { $sort: { createdAt: -1 } },
    { $lookup: { from: "listings", localField: "listingId", foreignField: "_id", as: "listing" } },
  ]).toArray();
  res.json({ data: rows.map((item) => ({ _id: item._id, listing: item.listing[0]?.title ?? "-", rating: `${item.rating} out of 5`, comment: item.comment, date: new Date(item.createdAt).toLocaleDateString("en-GB") })) });
});

router.get("/payments", buyers, async (req, res) => {
  const rows = await req.db.collection("payments").aggregate([
    { $lookup: { from: "orders", localField: "orderId", foreignField: "_id", as: "order" } },
    { $addFields: { order: { $first: "$order" } } },
    { $match: { $or: [{ "order.buyerId": req.user._id }, { "order.sellerId": req.user._id }] } },
    { $sort: { createdAt: -1 } }, { $limit: 100 },
    { $lookup: { from: "listings", localField: "order.listingId", foreignField: "_id", as: "listing" } },
  ]).toArray();
  res.json({ data: rows.map((item) => ({ _id: item._id, transaction: item.transactionId, listing: item.listing[0]?.title ?? "-", amount: `৳${item.amount}`, role: item.order.buyerId.equals(req.user._id) ? "Paid by you" : "Received", status: item.status })) });
});

export default router;
