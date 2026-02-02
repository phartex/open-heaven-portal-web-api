const express = require("express");
const cors = require("cors");
const openHeavensRoute = require("./routes/openHeavens.route");

const app = express();

// ✅ Use platform-provided PORT, fallback for local dev
const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server is running on port ${PORT}`);
});

// Enable CORS
app.use(cors());

// Parse JSON bodies
app.use(express.json());

// Routes
app.use("/api/open-heavens", openHeavensRoute);

// Health check
app.get("/", (_, res) => {
  res.send("Open Heavens API is running 🚀");
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
