import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { connectDB } from "./config/db.js";
import { errorHandler, notFound } from "./middlewares/errorHandler.js";
import sellerRoutes from "./routes/seller.js";
import adminRoutes from "./routes/admin.js";
import orderRoutes from "./routes/orders.js";
import paymentRoutes from "./routes/payments.js";
import accountRoutes from "./routes/account.js";
import statsRoutes from "./routes/stats.js";
import assistantRoutes from "./routes/assistant.js";
import manageRoutes from "./routes/manage.js";
import listingRoutes from "./routes/listings.js";
import categoryRoutes from "./routes/categories.js";

const app = express();
app.set("trust proxy", 1); // real client IP behind Vercel, for the AI rate limit

app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true })); // SSLCommerz sends form data

app.get("/", (req, res) => {
  res.json({ success: true, message: "Bechedaw API is running" });
});

// Every /api route gets a database connection (works locally and on Vercel)
app.use("/api", async (req, res, next) => {
  req.db = await connectDB();
  next();
});

app.get("/api/health", async (req, res) => {
  await req.db.command({ ping: 1 });
  res.json({ success: true, database: "connected" });
});

app.use("/api/listings", listingRoutes);
app.use("/api/categories", categoryRoutes);

app.use("/api/seller", sellerRoutes);
app.use("/api/admin", adminRoutes);

app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);

app.use("/api/account", accountRoutes);

app.use("/api/stats", statsRoutes);

app.use("/api/assistant", assistantRoutes);

app.use("/api/manage", manageRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;