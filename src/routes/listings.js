import { Router } from "express";
import { ObjectId } from "mongodb";
import { ApiError } from "../utils/ApiError.js";

const router = Router();
const sorts = {
  newest: { createdAt: -1 },
  "price-asc": { price: 1 },
  "price-desc": { price: -1 },
  popular: { views: -1 },
};
const live = { status: { $in: ["approved", "active"] } };
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const withCategory = [
  { $lookup: { from: "categories", localField: "categoryId", foreignField: "_id", as: "category" } },
  { $addFields: { categoryName: { $first: "$category.name" } } },
  { $project: { category: 0 } },
];

router.get("/", async (req, res) => {
  const { search, category, condition, location, min, max, sort, featured } = req.query;
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(req.query.limit) || 8, 1), 24);
  const match = { ...live };

  if (search) {
    const regex = { $regex: escape(String(search)), $options: "i" };
    match.$or = [{ title: regex }, { description: regex }];
  }
  if (category) {
    const found = await req.db.collection("categories").findOne({ name: String(category) });
    match.categoryId = found?._id ?? null;
  }
  if (condition) match.condition = String(condition);
  if (location) match.location = { $regex: escape(String(location)), $options: "i" };
  if (min || max) {
    match.price = {};
    if (Number(min)) match.price.$gte = Number(min);
    if (Number(max)) match.price.$lte = Number(max);
  }
  if (featured === "true") match.isFeatured = true;

  const listings = req.db.collection("listings");
  const [data, total] = await Promise.all([
    listings.aggregate([
      { $match: match },
      { $sort: { ...(sorts[sort] ?? sorts.newest), _id: 1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      ...withCategory,
    ]).toArray(),
    listings.countDocuments(match),
  ]);

  res.json({ success: true, data, total, page, totalPages: Math.ceil(total / limit) });
});

router.get("/:id", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) throw new ApiError(404, "Listing not found");
  const _id = new ObjectId(req.params.id);

  const { matchedCount } = await req.db.collection("listings").updateOne({ _id, ...live }, { $inc: { views: 1 } });
  if (!matchedCount) throw new ApiError(404, "Listing not found");

  const [data] = await req.db.collection("listings").aggregate([{ $match: { _id } }, ...withCategory]).toArray();

  // Public seller facts and the seller's trust score (average of all buyer ratings)
  const [seller] = await req.db.collection("users").aggregate([
    { $match: { _id: data.sellerId } },
    { $lookup: { from: "reviews", localField: "_id", foreignField: "sellerId", as: "reviews" } },
    { $project: {
      name: 1, businessName: 1, image: 1, reviewCount: { $size: "$reviews" },
      rating: { $round: [{ $ifNull: [{ $avg: "$reviews.rating" }, 0] }, 1] },
    } },
  ]).toArray();

  const reviews = await req.db.collection("reviews").aggregate([
    { $match: { listingId: _id } }, { $sort: { createdAt: -1 } }, { $limit: 5 },
    { $lookup: { from: "users", localField: "reviewerId", foreignField: "_id", as: "reviewer" } },
    { $project: { _id: 1, rating: 1, comment: 1, createdAt: 1, name: { $first: "$reviewer.name" } } },
  ]).toArray();

  res.json({
    success: true,
    data: { ...data, sellerId: undefined },
    seller: seller ? { name: seller.businessName || seller.name, image: seller.image ?? null, rating: seller.rating, reviewCount: seller.reviewCount } : null,
    reviews,
  });
});

export default router;
