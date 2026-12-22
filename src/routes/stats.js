import { Router } from "express";
import { requireRole } from "../middlewares/auth.js";

const router = Router();
const money = (value) => `৳${(value ?? 0).toLocaleString("en-US")}`;
const month = { $dateToString: { format: "%Y-%m", date: "$createdAt" } };
const counts = (field) => [{ $group: { _id: field, value: { $sum: 1 } } }, { $sort: { _id: 1 } }];
const byMonth = (extra = {}) => [{ $group: { _id: month, value: extra.value ?? { $sum: 1 } } }, { $sort: { _id: 1 } }, { $limit: 12 }];
const paid = { paymentStatus: "paid", status: { $nin: ["cancelled", "refunded"] } };
const revenue = [{ $match: paid }, { $group: { _id: null, sum: { $sum: "$amount" } } }];
const recentOrders = [
  { $sort: { createdAt: -1 } }, { $limit: 5 },
  { $lookup: { from: "listings", localField: "listingId", foreignField: "_id", as: "listing" } },
  { $project: { title: { $first: "$listing.title" }, amount: 1, status: 1 } },
];
const points = (rows = []) => rows.map((row) => ({ label: String(row._id ?? "none"), value: row.value }));
const total = (rows) => rows[0]?.n ?? 0;
const orderRows = (rows) => rows.map((order) => ({ title: order.title ?? "Removed listing", detail: `${money(order.amount)}, ${order.status}` }));

router.get("/user", requireRole("user", "seller"), async (req, res) => {
  const [[orders], reviews] = await Promise.all([
    req.db.collection("orders").aggregate([
      { $match: { buyerId: req.user._id } },
      { $facet: {
        count: [{ $count: "n" }], spent: revenue, recent: recentOrders,
        monthly: [{ $match: paid }, ...byMonth({ value: { $sum: "$amount" } })],
        byStatus: counts("$status"),
      } },
    ]).toArray(),
    req.db.collection("reviews").find({ reviewerId: req.user._id }).sort({ createdAt: -1 }).limit(5).toArray(),
  ]);
  res.json({
    cards: [
      { label: "Orders placed", value: total(orders.count) },
      { label: "Total spent", value: money(orders.spent[0]?.sum) },
      { label: "Wishlist", value: req.user.wishlist?.length ?? 0 },
    ],
    charts: [{ title: "Monthly spending (৳)", data: points(orders.monthly) }, { title: "Orders by status", data: points(orders.byStatus) }],
    lists: [
      { title: "Recent orders", rows: orderRows(orders.recent) },
      { title: "Recent reviews", rows: reviews.map((item) => ({ title: `${item.rating} out of 5`, detail: item.comment })) },
    ],
  });
});

router.get("/seller", requireRole("seller"), async (req, res) => {
  const mine = { sellerId: req.user._id };
  const [listings, [orders]] = await Promise.all([
    req.db.collection("listings").aggregate([{ $match: { ...mine, status: { $ne: "removed" } } }, ...counts("$status")]).toArray(),
    req.db.collection("orders").aggregate([
      { $match: { ...mine, paymentStatus: "paid" } },
      { $facet: {
        count: [{ $count: "n" }], revenue, shipping: [{ $match: { status: "confirmed" } }, { $count: "n" }],
        monthly: [{ $match: paid }, ...byMonth({ value: { $sum: "$amount" } })], recent: recentOrders,
      } },
    ]).toArray(),
  ]);
  const status = (name) => listings.find((row) => row._id === name)?.value ?? 0;
  res.json({
    cards: [
      { label: "Active listings", value: status("approved") + status("active") },
      { label: "Pending listings", value: status("pending") },
      { label: "Sold listings", value: status("sold") },
      { label: "Orders received", value: total(orders.count) },
      { label: "Sales revenue", value: money(orders.revenue[0]?.sum) },
      { label: "Pending shipments", value: total(orders.shipping) },
    ],
    charts: [{ title: "Monthly revenue (৳)", data: points(orders.monthly) }, { title: "Listings by status", data: points(listings) }],
    lists: [{ title: "Recent orders", rows: orderRows(orders.recent) }],
  });
});

router.get("/admin", requireRole("admin"), async (req, res) => {
  const [users, listings, [orders], monthlyListings, popular, applications] = await Promise.all([
    req.db.collection("users").aggregate([{ $group: { _id: { role: "$role", seller: "$sellerStatus" }, value: { $sum: 1 } } }]).toArray(),
    req.db.collection("listings").aggregate([{ $match: { status: { $ne: "removed" } } }, ...counts("$status")]).toArray(),
    req.db.collection("orders").aggregate([
      { $facet: { count: [{ $count: "n" }], revenue, monthly: byMonth(), monthlyRevenue: [{ $match: paid }, ...byMonth({ value: { $sum: "$amount" } })] } },
    ]).toArray(),
    req.db.collection("listings").aggregate(byMonth()).toArray(),
    req.db.collection("listings").aggregate([
      { $match: { status: { $ne: "removed" } } },
      { $group: { _id: "$categoryId", value: { $sum: 1 } } }, { $sort: { value: -1 } }, { $limit: 6 },
      { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "category" } },
      { $project: { _id: { $first: "$category.name" }, value: 1 } },
    ]).toArray(),
    req.db.collection("sellerApplications").aggregate([
      { $group: { _id: { month, status: "$status" }, value: { $sum: 1 } } }, { $sort: { "_id.month": 1 } },
      { $project: { _id: { $concat: ["$_id.month", " ", "$_id.status"] }, value: 1 } },
    ]).toArray(),
  ]);
  const sum = (match) => users.filter(match).reduce((all, row) => all + row.value, 0);
  const listed = (name) => listings.find((row) => row._id === name)?.value ?? 0;
  res.json({
    cards: [
      { label: "Total users", value: sum(() => true) },
      { label: "Sellers (approved)", value: sum((row) => row._id.seller === "approved") },
      { label: "Sellers (pending)", value: sum((row) => row._id.seller === "pending") },
      { label: "Active listings", value: listed("approved") + listed("active") },
      { label: "Pending listings", value: listed("pending") },
      { label: "Sold listings", value: listed("sold") },
      { label: "Total orders", value: total(orders.count) },
      { label: "Total revenue", value: money(orders.revenue[0]?.sum) },
    ],
    charts: [
      { title: "Monthly orders", data: points(orders.monthly) },
      { title: "Monthly revenue (৳)", data: points(orders.monthlyRevenue) },
      { title: "Monthly new listings", data: points(monthlyListings) },
      { title: "Popular categories", data: points(popular) },
      { title: "Listings by status", data: points(listings) },
      { title: "Seller applications by month", data: points(applications) },
    ],
    lists: [],
  });
});

export default router;
