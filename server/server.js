require("dotenv").config();
const express = require("express");
const cors = require("cors");
const connectDB = require("./config/db");
const apiRoutes = require("./routes/apiRoutes");
const { errorHandler } = require("./middleware/errorMiddleware");

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "OK", service: "Campus Engine API" });
});

// Ensure MongoDB is connected before handling API requests (cached across warm Vercel invocations)
app.use("/api", async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
});

app.use("/api", apiRoutes);

// Centralized Error Middleware
app.use(errorHandler);

const PORT = process.env.PORT || 5050;

async function start() {
  try {
    await connectDB();
    app.listen(PORT, () => {
      console.log(`Campus Engine Server running on http://localhost:${PORT}`);
    });
  } catch {
    process.exit(1);
  }
}

// Start HTTP listener when run directly (local dev), export app for Vercel Functions
if (require.main === module) {
  start();
}

module.exports = app;
