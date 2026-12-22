import { randomUUID } from "node:crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { notify } from "../utils/notify.js";
import { env } from "../config/env.js";
import { requireRole } from "../middlewares/auth.js";
import { ApiError } from "../utils/ApiError.js";

const router = Router();
const gateway = `https://${process.env.SSLCOMMERZ_IS_LIVE === "true" ? "securepay" : "sandbox"}.sslcommerz.com`;
const store = { store_id: process.env.SSLCOMMERZ_STORE_ID, store_passwd: process.env.SSLCOMMERZ_STORE_PASSWORD };
const live = { $in: ["approved", "active"] };

// The gateway silently rejects empty values and anything over 255 characters
const squash = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const field = (value, fallback = "") => squash(value).slice(0, 255) || fallback;

// Ask SSLCommerz for a checkout page, retrying once if the gateway times out
async function openSession(payload) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await fetch(`${gateway}/gwprocess/v4/api.php`, {
        method: "POST",
        body: payload,
        signal: AbortSignal.timeout(20_000),
      });
      return await response.json();
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}

router.post("/init", requireRole("user", "seller"), async (req, res) => {
  const { listingId, phone } = req.body ?? {};
  const address = squash(req.body?.address);
  if (!ObjectId.isValid(listingId)) throw new ApiError(400, "Invalid listing");
  if (!address || !/^01\d{9}$/.test(phone ?? "")) throw new ApiError(400, "Enter an address and an 11 digit phone number");
  if (address.length > 255) throw new ApiError(400, "Keep the address under 255 characters");

  // The price always comes from the database
  const listing = await req.db.collection("listings").findOne({ _id: new ObjectId(listingId), status: live });
  if (!listing) throw new ApiError(409, "This item is no longer available");
  if (listing.sellerId.equals(req.user._id)) throw new ApiError(400, "You cannot buy your own listing");

  // The gateway only accepts a positive amount with at most 2 decimals
  const amount = Number(listing.price);
  if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(409, "This item has an invalid price");
  const total = Math.round(amount * 100) / 100;

  const transactionId = `BD-${randomUUID().slice(0, 18)}`;
  const { insertedId: orderId } = await req.db.collection("orders").insertOne({
    buyerId: req.user._id, sellerId: listing.sellerId, listingId: listing._id, amount: total,
    status: "pending", paymentStatus: "unpaid", shippingAddress: address, createdAt: new Date(),
  });
  await req.db.collection("payments").createIndex({ transactionId: 1 }, { unique: true });
  await req.db.collection("payments").insertOne({ orderId, transactionId, amount: total, method: "SSLCommerz", status: "pending", createdAt: new Date() });

  const back = `${env.serverUrl}/api/payments`;
  let session;
  try {
    session = await openSession(new URLSearchParams({
      ...store, total_amount: total.toFixed(2), currency: "BDT", tran_id: transactionId,
      success_url: `${back}/success`, fail_url: `${back}/fail`, cancel_url: `${back}/cancel`, ipn_url: `${back}/ipn`,
      cus_name: field(req.user.name, "Customer"), cus_email: field(req.user.email), cus_add1: address,
      cus_city: "Dhaka", cus_country: "Bangladesh", cus_phone: phone,
      shipping_method: "NO", product_name: field(listing.title, "Item"), product_category: "Pre-owned", product_profile: "general",
    }));
  } catch (error) {
    console.error(`[payments] gateway unreachable for ${transactionId}: ${error.message}`);
    session = null;
  }

  if (session?.status !== "SUCCESS" || !session.GatewayPageURL) {
    console.error(`[payments] gateway rejected ${transactionId}: ${session?.status ?? "no response"} ${session?.failedreason ?? ""}`.trim());
    // Do not leave an unpaid order behind
    await req.db.collection("payments").deleteOne({ transactionId });
    await req.db.collection("orders").deleteOne({ _id: orderId });
    throw new ApiError(502, "The payment page could not open. Try again.");
  }
  res.json({ success: true, url: session.GatewayPageURL });
});

// Ask SSLCommerz itself before trusting anything that was posted back
async function confirm(db, body) {
  const payment = await db.collection("payments").findOne({ transactionId: String(body.tran_id) });
  if (!payment || !body.val_id) return false;
  if (payment.status === "paid") return true;

  const query = new URLSearchParams({ ...store, val_id: body.val_id, format: "json" });
  const check = await (await fetch(`${gateway}/validator/api/validationserverAPI.php?${query}`)).json();
  if (!["VALID", "VALIDATED"].includes(check.status) || check.tran_id !== payment.transactionId
    || check.currency_type !== "BDT" || Number(check.currency_amount) !== payment.amount) return false;

  // Only the first callback gets past this line
  const { modifiedCount } = await db.collection("payments").updateOne(
    { _id: payment._id, status: { $ne: "paid" } }, { $set: { status: "paid", gatewayResponse: check } },
  );
  if (!modifiedCount) return true;

  const order = await db.collection("orders").findOne({ _id: payment.orderId });
  const sold = await db.collection("listings").updateOne({ _id: order.listingId, status: live }, { $set: { status: "sold" } });
  // If someone else bought it first, cancel so it can be refunded
  await db.collection("orders").updateOne(
    { _id: order._id },
    { $set: { paymentStatus: "paid", status: sold.modifiedCount ? "confirmed" : "cancelled", updatedAt: new Date() } },
  );
  if (sold.modifiedCount) {
    await notify(db, order.sellerId, "You have a new paid order. Please ship it.");
    await notify(db, order.buyerId, "Payment successful. The seller will ship your order.");
  } else {
    await notify(db, order.buyerId, "Payment received, but the item was sold to someone else. The order is cancelled and will be refunded.");
  }
  return true;
}

router.post("/success", async (req, res) => {
  const ok = await confirm(req.db, req.body);
  res.redirect(303, `${env.clientUrl}/dashboard/orders?payment=${ok ? "success" : "failed"}`);
});

router.post("/ipn", async (req, res) => {
  await confirm(req.db, req.body);
  res.sendStatus(200);
});

router.post(["/fail", "/cancel"], async (req, res) => {
  await req.db.collection("payments").updateOne({ transactionId: String(req.body.tran_id), status: "pending" }, { $set: { status: "failed" } });
  res.redirect(303, `${env.clientUrl}/dashboard/orders?payment=failed`);
});

export default router;
