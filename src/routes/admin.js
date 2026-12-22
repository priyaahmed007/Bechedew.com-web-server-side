import { Router } from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../middlewares/auth.js";
import { ApiError } from "../utils/ApiError.js";
import { notify } from "../utils/notify.js";
import { documentUrl } from "../utils/documents.js";

const router = Router();
router.use(requireRole("admin"));

router.get("/pending", async (req, res) => {
  const [sellers, listings] = await Promise.all([
    req.db.collection("users").find({ role: "seller", sellerStatus: "pending" }, { projection: { name: 1, email: 1 } }).toArray(),
    req.db.collection("listings").find({ status: "pending" }, { projection: { title: 1, price: 1 } }).toArray(),
  ]);
  const found = await req.db.collection("sellerApplications").find({ status: "pending" }).toArray();
  const applications = found.map((item) => ({ _id: item._id, title: item.businessName, document: item.nidOrDocument ? documentUrl(item.nidOrDocument) : null }));
  res.json({ success: true, sellers, listings, applications });
});

router.patch("/applications/:id", async (req, res) => {
  const { decision } = req.body ?? {};
  if (!ObjectId.isValid(req.params.id) || !["approved", "rejected"].includes(decision)) throw new ApiError(400, "Invalid request");

  const application = await req.db.collection("sellerApplications").findOneAndUpdate(
    { _id: new ObjectId(req.params.id), status: "pending" },
    { $set: { status: decision, reviewedBy: req.user._id, reviewedAt: new Date() } },
  );
  if (!application) throw new ApiError(404, "Nothing pending with this ID");
  if (decision === "approved") {
    const { userId, businessName, businessDescription } = application;
    await req.db.collection("users").updateOne(
      { _id: userId }, { $set: { role: "seller", sellerStatus: "approved", businessName, businessDescription } },
    );
  }
  await notify(req.db, application.userId, decision === "approved" ? "Your seller application was approved. Open your seller dashboard to start selling." : "Your seller application was rejected. You can apply again.");
  res.json({ success: true });
});

router.patch("/:type/:id", async (req, res) => {
  const { type, id } = req.params;
  const { decision } = req.body ?? {};
  if (!["sellers", "listings"].includes(type) || !ObjectId.isValid(id) || !["approved", "rejected"].includes(decision)) {
    throw new ApiError(400, "Invalid request");
  }
  const _id = new ObjectId(id);
  const result = type === "sellers"
    ? await req.db.collection("users").updateOne({ _id, role: "seller", sellerStatus: "pending" }, { $set: { sellerStatus: decision } })
    : await req.db.collection("listings").updateOne({ _id, status: "pending" }, { $set: { status: decision } });
  if (!result.matchedCount) throw new ApiError(404, "Nothing pending with this ID");
  if (type === "sellers") {
    await notify(req.db, _id, `Your seller account was ${decision}.`);
  } else {
    const listing = await req.db.collection("listings").findOne({ _id });
    await notify(req.db, listing.sellerId, `Your listing "${listing.title}" was ${decision}.`);
  }
  res.json({ success: true });
});

export default router;
