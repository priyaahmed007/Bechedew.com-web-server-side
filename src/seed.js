// Demo data: node src/seed.js (safe to run again)
import { ObjectId } from "mongodb";
import { connectDB } from "./config/db.js";

const db = await connectDB();
const items = [
  ["iPhone 12, 128GB", "Electronics", 32000, "used", "Dhanmondi, Dhaka"],
  ["Dell Latitude laptop", "Electronics", 28500, "refurbished", "Mirpur, Dhaka"],
  ["Sony headphones", "Electronics", 6500, "like-new", "Uttara, Dhaka"],
  ["Study table", "Furniture", 3500, "used", "Mohammadpur, Dhaka"],
  ["Three seat sofa", "Furniture", 14000, "used", "Banani, Dhaka"],
  ["Office chair", "Furniture", 4200, "like-new", "Chattogram"],
  ["Yamaha FZ motorcycle", "Vehicles", 165000, "used", "Gazipur"],
  ["Road bicycle", "Vehicles", 11000, "used", "Sylhet"],
  ["CSE textbook bundle", "Books", 1800, "used", "Tejgaon, Dhaka"],
  ["Denim jacket", "Fashion", 900, "like-new", "Bashundhara, Dhaka"],
  ["Microwave oven", "Home Appliances", 7000, "used", "Khulna"],
  ["Mini fridge", "Home Appliances", 12500, "refurbished", "Rajshahi"],
];
const sellerId = new ObjectId("000000000000000000000001");

for (const [index, [title, category, price, condition, location]] of items.entries()) {
  const { _id: categoryId } = await db.collection("categories").findOneAndUpdate(
    { name: category },
    { $setOnInsert: { name: category, isActive: true, createdAt: new Date() } },
    { upsert: true, returnDocument: "after" },
  );
  await db.collection("listings").updateOne(
    { title, isDemo: true },
    { $setOnInsert: {
      title, categoryId, price, condition, location, sellerId, isDemo: true,
      description: `Demo listing: ${title} in ${condition.replace("-", " ")} condition.`,
      status: "approved", views: 0, createdAt: new Date(),
    },
      $set: { images: [`/demo/${category.toLowerCase().replace(" ", "-")}.svg`], isFeatured: index < 8 },
    },
    { upsert: true },
  );
}
console.log("Demo listings added");
process.exit(0);
