import { Router } from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../middlewares/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { notify } from "../utils/notify.js";

const router = Router();
router.use(requireRole("admin"));

const toId = (value) => {
  if (!ObjectId.isValid(value)) throw new ApiError(404, "Not found");
  return new ObjectId(value);
};
const like = (text) => ({ $regex: String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" });
const day = (date) => (date ? new Date(date).toLocaleDateString("en-GB") : "-");
const taka = (value) => `৳${value}`;
const done = { success: true };

router.get("/users", async (req, res) => {
  const match = { role: { $in: ["user", "seller"] } };
  if (req.query.search) match.$or = [{ name: like(req.query.search) }, { email: like(req.query.search) }];
  const users = await req.db.collection("users").find(match).sort({ createdAt: -1 }).limit(100).toArray();
  res.json({ data: users.map((user) => ({ _id: user._id, name: user.name, email: user.email, role: user.role, seller: user.sellerStatus ?? "-", status: user.isBanned ? "Banned" : "Active" })) });
});

router.patch("/users/:id", async (req, res) => {
  const changes = {
    ban: { isBanned: true }, unban: { isBanned: false },
    promote: { role: "seller", sellerStatus: "approved" },
  }[req.body?.action];
  if (!changes) throw new ApiError(400, "Invalid action");
  const { matchedCount } = await req.db.collection("users").updateOne({ _id: toId(req.params.id), role: { $ne: "admin" } }, { $set: changes });
  if (!matchedCount) throw new ApiError(404, "User not found");
  res.json(done);
});

router.get("/sellers", async (req, res) => {
  const match = { role: "seller" };
  if (req.query.status) match.sellerStatus = req.query.status;
  if (req.query.search) match.$or = [{ name: like(req.query.search) }, { email: like(req.query.search) }];
  const sellers = await req.db.collection("users").find(match).sort({ createdAt: -1 }).limit(100).toArray();
  res.json({ data: sellers.map((user) => ({ _id: user._id, name: user.name, email: user.email, business: user.businessName ?? "-", seller: user.sellerStatus ?? "-", status: user.isBanned ? "Banned" : user.isSuspended ? "Suspended" : "Active" })) });
});

router.patch("/sellers/:id", async (req, res) => {
  const changes = { suspend: { isSuspended: true }, unsuspend: { isSuspended: false } }[req.body?.action];
  if (!changes) throw new ApiError(400, "Invalid action");
  const { matchedCount } = await req.db.collection("users").updateOne({ _id: toId(req.params.id), role: "seller" }, { $set: changes });
  if (!matchedCount) throw new ApiError(404, "Seller not found");
  res.json(done);
});

const row = (title, detail) => ({ title, detail });

router.get("/users/:id/details", async (req, res) => {
  const _id = toId(req.params.id);
  const user = await req.db.collection("users").findOne({ _id, role: { $ne: "admin" } });
  if (!user) throw new ApiError(404, "User not found");

  const orders = (match) => req.db.collection("orders").aggregate([
    { $match: match }, { $sort: { createdAt: -1 } }, { $limit: 20 },
    { $lookup: { from: "listings", localField: "listingId", foreignField: "_id", as: "listing" } },
  ]).toArray();
  const lines = (items) => items.map((order) => row(order.listing[0]?.title ?? "Removed listing", `${taka(order.amount)}, ${order.status}, ${order.paymentStatus}`));

  const lists = [{ title: "Orders as buyer", rows: lines(await orders({ buyerId: _id })) }];
  if (user.role === "seller") {
    const listings = await req.db.collection("listings").find({ sellerId: _id, status: { $ne: "removed" } }).sort({ createdAt: -1 }).limit(20).toArray();
    lists.push({ title: "Listings", rows: listings.map((item) => row(item.title, `${taka(item.price)}, ${item.status}`)) });
    lists.push({ title: "Sales", rows: lines(await orders({ sellerId: _id, paymentStatus: "paid" })) });
  }
  res.json({ user: { name: user.name, email: user.email, role: user.role, phone: user.phone ?? "-", sellerStatus: user.sellerStatus ?? "-", business: user.businessName ?? "-", account: user.isBanned ? "Banned" : user.isSuspended ? "Suspended" : "Active" }, lists });
});

router.get("/orders/:id/details", async (req, res) => {
  const [data] = await req.db.collection("orders").aggregate([
    { $match: { _id: toId(req.params.id) } },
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

router.get("/listings", async (req, res) => {
  const match = { status: { $ne: "removed" } };
  if (req.query.search) match.title = like(req.query.search);
  if (req.query.status) match.status = req.query.status;
  const sorts = { newest: { createdAt: -1 }, oldest: { createdAt: 1 }, "price-asc": { price: 1 }, "price-desc": { price: -1 }, views: { views: -1 } };
  const listings = await req.db.collection("listings").find(match).sort(sorts[req.query.sort] ?? sorts.newest).limit(100).toArray();
  res.json({ data: listings.map((item) => ({ _id: item._id, title: item.title, price: taka(item.price), status: item.status, featured: item.isFeatured ? "Yes" : "No", views: String(item.views ?? 0) })) });
});

router.patch("/listings/:id", async (req, res) => {
  const changes = { feature: { isFeatured: true }, unfeature: { isFeatured: false }, remove: { status: "removed" } }[req.body?.action];
  if (!changes) throw new ApiError(400, "Invalid action");
  await req.db.collection("listings").updateOne({ _id: toId(req.params.id) }, { $set: changes });
  res.json(done);
});

router.get("/categories", async (req, res) => {
  const data = await req.db.collection("categories").aggregate([
    { $lookup: { from: "listings", localField: "_id", foreignField: "categoryId", as: "items" } },
    { $project: { name: 1, description: { $ifNull: ["$description", "-"] }, status: { $cond: ["$isActive", "Active", "Hidden"] }, listings: { $toString: { $size: "$items" } } } },
    { $sort: { name: 1 } },
  ]).toArray();
  res.json({ data });
});

router.post("/categories", async (req, res) => {
  const { name, description, image } = req.body ?? {};
  if (!String(name ?? "").trim()) throw new ApiError(400, "Category name is required");
  if (String(image ?? "").trim() && !String(image).trim().startsWith("https://")) throw new ApiError(400, "The image link must start with https://");
  if (await req.db.collection("categories").findOne({ name: String(name).trim() })) throw new ApiError(409, "This category already exists");
  await req.db.collection("categories").insertOne({ name: String(name).trim(), description: String(description ?? "").trim(), image: String(image ?? "").trim(), isActive: true, createdAt: new Date() });
  res.status(201).json(done);
});

router.patch("/categories/:id", async (req, res) => {
  const { name, toggle, description, image } = req.body ?? {};
  const _id = toId(req.params.id);
  if (description !== undefined || image !== undefined) {
    const changes = {};
    if (description !== undefined) changes.description = String(description).trim().slice(0, 300);
    if (image !== undefined) {
      const url = String(image).trim();
      if (url && !url.startsWith("https://")) throw new ApiError(400, "The image link must start with https://");
      changes.image = url;
    }
    await req.db.collection("categories").updateOne({ _id }, { $set: changes });
  } else if (toggle) {
    const category = await req.db.collection("categories").findOne({ _id });
    await req.db.collection("categories").updateOne({ _id }, { $set: { isActive: !category?.isActive } });
  } else if (String(name ?? "").trim()) {
    await req.db.collection("categories").updateOne({ _id }, { $set: { name: String(name).trim() } });
  } else throw new ApiError(400, "Nothing to change");
  res.json(done);
});

router.delete("/categories/:id", async (req, res) => {
  const _id = toId(req.params.id);
  if (await req.db.collection("listings").findOne({ categoryId: _id })) throw new ApiError(409, "This category has listings, so it cannot be deleted. Hide it instead.");
  await req.db.collection("categories").deleteOne({ _id });
  res.json(done);
});

router.get("/orders", async (req, res) => {
  const { search, status, paymentStatus, from, to } = req.query;
  const match = {};
  if (status) match.status = status;
  if (paymentStatus) match.paymentStatus = paymentStatus;
  // Date filter: "from" and "to" are YYYY-MM-DD and both days are included
  const start = from ? new Date(`${from}T00:00:00+06:00`) : null;
  const end = to ? new Date(`${to}T23:59:59.999+06:00`) : null;
  if (start && !isNaN(start)) match.createdAt = { $gte: start };
  if (end && !isNaN(end)) match.createdAt = { ...match.createdAt, $lte: end };
  const rows = await req.db.collection("orders").aggregate([
    { $match: match },
    { $lookup: { from: "users", localField: "buyerId", foreignField: "_id", as: "buyer" } },
    { $lookup: { from: "listings", localField: "listingId", foreignField: "_id", as: "listing" } },
    { $addFields: { buyerName: { $first: "$buyer.name" }, buyerEmail: { $first: "$buyer.email" }, title: { $first: "$listing.title" }, text: { $toString: "$_id" } } },
    ...(search ? [{ $match: { $or: [{ text: like(search) }, { buyerName: like(search) }, { buyerEmail: like(search) }] } }] : []),
    { $sort: { createdAt: -1 } }, { $limit: 100 },
  ]).toArray();
  res.json({ data: rows.map((order) => ({ _id: order._id, order: order.text.slice(-8), listing: order.title ?? "-", buyer: order.buyerName ?? "-", amount: taka(order.amount), status: order.status, payment: order.paymentStatus, refund: order.refundRequested ? `Requested: ${order.refundReason}` : "-", date: day(order.createdAt) })) });
});

router.patch("/orders/:id/refund", async (req, res) => {
  const _id = toId(req.params.id);
  const order = await req.db.collection("orders").findOne({ _id, paymentStatus: "paid" });
  if (!order) throw new ApiError(409, "Only paid orders can be refunded");
  await req.db.collection("orders").updateOne({ _id }, { $set: { status: "refunded", paymentStatus: "refunded", updatedAt: new Date() } });
  await req.db.collection("payments").updateOne({ orderId: _id }, { $set: { status: "refunded" } });
  // Put the item back on sale only if no other buyer has a paid order for it
  const otherSale = await req.db.collection("orders").findOne({
    listingId: order.listingId, _id: { $ne: _id }, paymentStatus: "paid", status: { $in: ["confirmed", "shipped", "delivered"] },
  });
  if (!otherSale) await req.db.collection("listings").updateOne({ _id: order.listingId, status: "sold" }, { $set: { status: "approved" } });
  await notify(req.db, order.buyerId, "Your order was refunded. The money will return to your payment method.");
  res.json(done);
});

router.get("/transactions", async (req, res) => {
  const rows = await req.db.collection("payments").aggregate([
    { $sort: { createdAt: -1 } }, { $limit: 100 },
    { $lookup: { from: "orders", localField: "orderId", foreignField: "_id", as: "order" } },
    { $addFields: { order: { $first: "$order" } } },
    { $lookup: { from: "users", localField: "order.buyerId", foreignField: "_id", as: "buyer" } },
    { $lookup: { from: "users", localField: "order.sellerId", foreignField: "_id", as: "seller" } },
  ]).toArray();
  res.json({ data: rows.map((item) => ({ _id: item._id, transaction: item.transactionId, order: String(item.orderId).slice(-8), buyer: item.buyer[0]?.name ?? "-", seller: item.seller[0]?.name ?? "-", amount: taka(item.amount), method: item.method, status: item.status })) });
});

router.get("/reviews", async (req, res) => {
  const rows = await req.db.collection("reviews").aggregate([
    { $sort: { createdAt: -1 } }, { $limit: 100 },
    { $lookup: { from: "users", localField: "reviewerId", foreignField: "_id", as: "reviewer" } },
  ]).toArray();
  res.json({ data: rows.map((item) => ({ _id: item._id, reviewer: item.reviewer[0]?.name ?? "-", rating: `${item.rating} out of 5`, comment: item.comment, date: day(item.createdAt) })) });
});

router.delete("/reviews/:id", async (req, res) => {
  await req.db.collection("reviews").deleteOne({ _id: toId(req.params.id) });
  res.json(done);
});

export default router;
