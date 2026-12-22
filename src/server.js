import app from "./app.js";
import { env } from "./config/env.js";
import { connectDB } from "./config/db.js";

try {
  await connectDB();
  console.log("MongoDB connected");
  app.listen(env.port, () => {
    console.log(`Server running on http://localhost:${env.port}`);
  });
} catch (error) {
  console.error("Failed to start server:", error.message);
  process.exit(1);
}