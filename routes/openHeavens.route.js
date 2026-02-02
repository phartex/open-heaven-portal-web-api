const express = require("express");
const { scrapeOpenHeavensByDate } = require("../scraper/openHeavens.scraper");

const router = express.Router();


const getLocalISODate = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};


router.get("/date/:date", async (req, res) => {
  let { date } = req.params;

  // Allow the word "today" (LOCAL date, not UTC)
  if (date.toLowerCase() === "today") {
    date = getLocalISODate();
    console.log("Fetching Open Heavens for today (LOCAL):", date);
  } else {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(date)) {
      return res.status(400).json({
        success: false,
        error: "Invalid date. Use YYYY-MM-DD or 'today'",
      });
    }
  }

  try {
    const data = await scrapeOpenHeavensByDate(date);
    res.json({ success: true, data });
  } catch (err) {
    console.error("❌ Scrape error:", err.message);
    res.status(404).json({
      success: false,
      error: err.message,
    });
  }
});


// GET /api/open-heavens/today
router.get("/today", async (req, res) => {
  const today = new Date().toISOString().split("T")[0];
  try {
    const data = await scrapeOpenHeavensByDate(today);
    res.json({ success: true, data });
  } catch (err) {
    console.error("❌ Scrape error:", err.message);
    res.status(404).json({ success: false, error: err.message });
  }
});

module.exports = router;