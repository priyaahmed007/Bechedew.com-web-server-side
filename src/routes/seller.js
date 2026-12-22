import { Router } from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../middlewares/auth.js";
import { ApiError } from "../utils/ApiError.js";

const router = Router();
router.use(requireRole("seller"));

const toId = (id) => {
  if (!ObjectId.isValid(id)) throw new ApiError(404, "Listing not found");
  return new ObjectId(id);
};
// Only the owner's listing can match
const mine = (req) => ({ _id: toId(req.params.id), sellerId: req.user._id, status: { $ne: "removed" } });

async function readBody(req) {
  const { title, description, category, condition, location, price, images } = req.body ?? {};
  const text = [title, description, location].map((value) => String(value ?? "").trim());
  if (text.some((value) => !value)) throw new ApiError(400, "Fill in every field");
  if (!(Number(price) > 0)) throw new ApiError(400, "Price must be more than 0");
  if (!["new", "like-new", "used", "refurbished"].includes(condition)) throw new ApiError(400, "Choose a condition");
  // Images are optional (0 to 5), but any image given must be a real link
  if (!Array.isArray(images) || images.length > 5 || !images.every((url) => typeof url === "string" && (url.startsWith("https://") || url.startsWith("/demo/")))) {
    throw new ApiError(400, "Add up to 5 images");
  }
  const found = await req.db.collection("categories").findOne({ name: String(category), isActive: true });
  if (!found) throw new ApiError(400, "Choose a category");
  return {
    title: text[0], description: text[1], location: text[2], condition, images,
    price: Number(price), categoryId: found._id, status: "pending", updatedAt: new Date(),
  };
}

router.get("/profile", (req, res) => {
  res.json({ success: true, businessName: req.user.businessName ?? "", businessDescription: req.user.businessDescription ?? "" });
});

router.put("/profile", async (req, res) => {
  const { businessName, businessDescription } = req.body ?? {};
  if (![businessName, businessDescription].every((value) => String(value ?? "").trim())) throw new ApiError(400, "Fill in every field");
  await req.db.collection("users").updateOne({ _id: req.user._id }, { $set: { businessName: String(businessName).trim(), businessDescription: String(businessDescription).trim() } });
  res.json({ success: true });
});

router.get("/listings", async (req, res) => {
  const data = await req.db.collection("listings").aggregate([
    { $match: { sellerId: req.user._id, status: { $ne: "removed" } } },
    { $sort: { createdAt: -1 } },
    { $lookup: { from: "categories", localField: "categoryId", foreignField: "_id", as: "category" } },
    { $addFields: { categoryName: { $first: "$category.name" } } },
    { $project: { category: 0 } },
  ]).toArray();
  res.json({ success: true, data });
});

router.post("/listings", async (req, res) => {
  const listing = { ...(await readBody(req)), sellerId: req.user._id, views: 0, isFeatured: false, createdAt: new Date() };
  await req.db.collection("listings").insertOne(listing);
  res.status(201).json({ success: true });
});

router.put("/listings/:id", async (req, res) => {
  const filter = mine(req);
  const busy = await req.db.collection("orders").findOne({ listingId: filter._id, status: { $in: ["confirmed", "shipped"] } });
  if (busy) throw new ApiError(409, "This listing has an open order");
  const { matchedCount } = await req.db.collection("listings").updateOne(
    { ...filter, status: { $nin: ["sold", "removed"] } }, { $set: await readBody(req) },
  );
  if (!matchedCount) throw new ApiError(404, "Listing not found or already sold");
  res.json({ success: true });
});

router.delete("/listings/:id", async (req, res) => {
  // Kept in the database so old orders still work
  const { matchedCount } = await req.db.collection("listings").updateOne(mine(req), { $set: { status: "removed" } });
  if (!matchedCount) throw new ApiError(404, "Listing not found");
  res.json({ success: true });
});

export default router;
