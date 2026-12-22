// Creates the demo accounts. Start the client app first, then run: node src/demo-users.js
import { connectDB } from "./config/db.js";
import { env } from "./config/env.js";

const accounts = [
  ["Demo Admin", "admin@bechedaw.com", "Admin123", { role: "admin" }],
  ["Approved Seller", "seller@bechedaw.com", "Seller123", { role: "seller", sellerStatus: "approved" }],
  ["Pending Seller", "pending@bechedaw.com", "Seller123", { role: "seller", sellerStatus: "pending" }],
  ["Demo Buyer", "buyer@bechedaw.com", "Buyer123", { role: "user" }],
  ["Banned User", "banned@bechedaw.com", "Buyer123", { role: "user", isBanned: true }],
];

const db = await connectDB();

for (const [name, email, password, access] of accounts) {
  if (!(await db.collection("users").findOne({ email }))) {
    // Sign up through the website so the password is hashed correctly
    const res = await fetch(`${env.clientUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: env.clientUrl },
      body: JSON.stringify({ name, email, password, image: "https://placehold.co/100x100", accountType: "buy" }),
    });
    if (!res.ok) {
      console.log(`${email} failed: ${await res.text()}`);
      continue;
    }
  }
  await db.collection("users").updateOne({ email }, { $set: { isBanned: false, ...access } });
  console.log(`${email} ready`);
}
process.exit(0);
