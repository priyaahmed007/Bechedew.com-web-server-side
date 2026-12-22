import "dotenv/config";

const required = ["MONGODB_URI", "DB_NAME", "CLIENT_URL"];
const missing = required.filter((name) => !process.env[name]);

if (missing.length) {
  throw new Error(`Missing environment variables: ${missing.join(", ")}`);
}

export const env = {
  port: process.env.PORT || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  mongoUri: process.env.MONGODB_URI,
  dbName: process.env.DB_NAME,
  serverUrl: (process.env.SERVER_URL || "http://localhost:5000").replace(/\/$/, ""),
  clientUrl: process.env.CLIENT_URL.replace(/\/$/, ""),
};