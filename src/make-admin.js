// Register with ADMIN_EMAIL on the website first, then run: node src/make-admin.js
import { connectDB } from "./config/db.js";

const db = await connectDB();
const { matchedCount } = await db.collection("users").updateOne(
  { email: process.env.ADMIN_EMAIL?.toLowerCase() },
  { $set: { role: "admin" }, $unset: { sellerStatus: "" } },
);
console.log(matchedCount ? "Admin ready. Log out and log in again." : "Register with ADMIN_EMAIL first.");
process.exit(0);
