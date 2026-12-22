import { Router } from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../middlewares/auth.js";
import { ApiError } from "../utils/ApiError.js";

const router = Router();
router.use(requireRole("user", "seller"));

router.get("/", async (req, res) => {
  const list = (match) => req.db.collection("orders").aggregate([
    { $match: match },
    { $sort: { createdAt: -1 } },
    { $lookup: { from: "listings", localField: "listingId", foreignField: "_id", as: "listing" } },
    { $lookup: { from: "users", localField: "buyerId", foreignField: "_id", as: "buyer" } },
    { $lookup: { from: "reviews", localField: "_id", foreignField: "orderId", as: "review" } },
    { $addFields: { buyerName: { $first: "$buyer.name" }, title: { $first: "$listing.title" }, reviewed: { $gt: [{ $size: "$review" }, 0] } } },
    { $project: { listing: 0, review: 0, buyer: 0 } },
  ]).toArray();
  const [purchases, sales] = await Promise.all([
    list({ buyerId: req.user._id }),
    list({ sellerId: req.user._id, paymentStatus: "paid", status: { $ne: "cancelled" } }),
  ]);
  res.json({ success: true, purchases, sales });
});

router.get("/:id", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) throw new ApiError(404, "Order not found");
  const me = req.user._id;
  const [data] = await req.db.collection("orders").aggregate([
    { $match: { _id: new ObjectId(req.params.id), $or: [{ buyerId: me }, { sellerId: me }] } },
    { $lookup: { from: "listings", localField: "listingId", foreignField: "_id", as: "listing" } },
    { $lookup: { from: "users", localField: "buyerId", foreignField: "_id", as: "buyer" } },
    { $lookup: { from: "users", localField: "sellerId", foreignField: "_id", as: "seller" } },
    { $lookup: { from: "payments", localField: "_id", foreignField: "orderId", as: "payment" } },
    { $project: {
      title: { $first: "$listing.title" }, buyerName: { $first: "$buyer.name" }, sellerName: { $first: "$seller.name" },
      transactionId: { $first: "$payment.transactionId" }, amount: 1, status: 1, paymentStatus: 1, shippingAddress: 1, createdAt: 1,
    } },
  ]).toArray();
  if (!data) throw new ApiError(404, "Order not found");
  res.json({ success: true, data });
});

router.post("/:id/refund-request", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) throw new ApiError(404, "Order not found");
  const reason = String(req.body?.reason ?? "").trim().slice(0, 300);
  if (!reason) throw new ApiError(400, "Tell us why you want a refund");
  const { matchedCount } = await req.db.collection("orders").updateOne(
    { _id: new ObjectId(req.params.id), buyerId: req.user._id, paymentStatus: "paid", status: { $in: ["confirmed", "shipped", "delivered"] }, refundRequested: { $ne: true } },
    { $set: { refundRequested: true, refundReason: reason, updatedAt: new Date() } },
  );
  if (!matchedCount) throw new ApiError(409, "A refund cannot be requested for this order");
  res.json({ success: true });
});

router.patch("/:id", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) throw new ApiError(404, "Order not found");
  const { status } = req.body ?? {};
  // Seller ships, buyer or seller completes delivery, buyer cancels an unpaid order
  const rules = { shipped: [["sellerId"], "confirmed"], delivered: [["buyerId", "sellerId"], "shipped"], cancelled: [["buyerId"], "pending"] };
  if (!Object.hasOwn(rules, status)) throw new ApiError(400, "Invalid status");
  const [owners, from] = rules[status];
  const { matchedCount } = await req.db.collection("orders").updateOne(
    { _id: new ObjectId(req.params.id), $or: owners.map((owner) => ({ [owner]: req.user._id })), status: from, ...(status === "cancelled" && { paymentStatus: "unpaid" }) },
    { $set: { status, updatedAt: new Date() } },
  );
  if (!matchedCount) throw new ApiError(409, "This order cannot be changed");
  res.json({ success: true });
});

export default router;
