import { createHash } from "node:crypto";

const sha1 = (text) => createHash("sha1").update(text);
const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = process.env;

// Lets the browser upload one private file without seeing the secret
export const uploadTicket = () => {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = sha1(`timestamp=${timestamp}&type=authenticated${secret}`).digest("hex");
  return { cloud, apiKey: key, timestamp, signature };
};

// Signed link so only people we give it to can open the document
export const documentUrl = ({ publicId, format }) => {
  const file = `${publicId}.${format}`;
  const signature = sha1(file + secret).digest("base64url").slice(0, 8);
  return `https://res.cloudinary.com/${cloud}/image/authenticated/s--${signature}--/${file}`;
};
