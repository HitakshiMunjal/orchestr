const dns = require("dns");
// Override local ISP DNS for Atlas SRV lookups in local dev only; Vercel's cloud DNS resolves SRV natively
if (!process.env.VERCEL) {
  try {
    dns.setServers(["8.8.8.8", "8.8.4.4"]);
  } catch {
    // Ignore on restricted DNS environments
  }
}
const mongoose = require("mongoose");
const { detectTransactionSupport } = require("./transactions");

let connectPromise = null;

async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (!connectPromise) {
    const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/campus_engine";
    connectPromise = mongoose
      .connect(uri)
      .then(async (conn) => {
        console.log(`MongoDB Connected: ${conn.connection.host}`);
        const txn = await detectTransactionSupport();
        console.log(
          txn
            ? "MongoDB transactions: ENABLED (replica set detected)"
            : "MongoDB transactions: standalone server — using atomic single-document fallback"
        );
        return conn.connection;
      })
      .catch((err) => {
        connectPromise = null;
        console.error(`MongoDB Connection Error: ${err.message}`);
        throw err;
      });
  }

  return connectPromise;
}

connectDB.connectDB = connectDB;
module.exports = connectDB;
