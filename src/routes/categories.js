import { Router } from "express";

const router = Router();

// Public list of visible categories, with how many live listings each has
router.get("/", async (req, res) => {
  const data = await req.db.collection("categories").aggregate([
    { $match: { isActive: true } },
    { $lookup: {
      from: "listings", as: "items",
      let: { id: "$_id" },
      pipeline: [{ $match: { $expr: { $eq: ["$categoryId", "$$id"] }, status: { $in: ["approved", "active"] } } }, { $project: { _id: 1 } }],
    } },
    { $project: { name: 1, description: 1, image: 1, count: { $size: "$items" } } },
    { $sort: { name: 1 } },
  ]).toArray();
  res.json({ success: true, data });
});

export default router;
