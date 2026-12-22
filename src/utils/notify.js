export const notify = (db, userId, message) =>
  db.collection("notifications").insertOne({ userId, message, read: false, createdAt: new Date() });
