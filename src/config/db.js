import { MongoClient } from "mongodb";
import { env } from "./env.js";

const client = new MongoClient(env.mongoUri);
let connection;

export async function connectDB() {
  if (!connection) {
    connection = client.connect().catch((error) => {
      connection = undefined; // allow a retry on the next request
      throw error;
    });
  }
  await connection;
  return client.db(env.dbName);
}