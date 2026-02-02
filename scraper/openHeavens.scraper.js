const axios = require("axios");
const cheerio = require("cheerio");

const formatDateForUrl = (date) => {
  const d = new Date(date + "T00:00:00");
  const day = d.getDate();
  const month = d.toLocaleString("en-US", { month: "long" }).toLowerCase();
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
};

const tryFetch = async (url) => {
  try {
    const res = await axios.get(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      timeout: 10000,
    });
    if (res.status === 200 && res.data && res.data.length > 1000) {
      return res.data;
    }
    return null;
  } catch (err) {
    console.log(`❌ Fetch failed for ${url} — ${err.message}`);
    return null;
  }
};

const scrapeOpenHeavensByDate = async (date) => {
  const formattedDate = formatDateForUrl(date);

  const days = [
    "",
    "-thursday-daily-devotional",
    "-friday-daily-devotional",
    "-saturday-daily-devotional",
    "-sunday-daily-devotional",
    "-monday-daily-devotional",
    "-tuesday-daily-devotional",
    "-wednesday-daily-devotional",
  ];

  const urlVariants = [];
  for (const day of days) {
    urlVariants.push(`https://flatimes.com/open-heaven-${formattedDate}${day}`);
    urlVariants.push(`https://flatimes.com/open-heavens-${formattedDate}${day}`);
  }

  let html = null;
  let sourceUrl = null;

  for (const url of urlVariants) {
    html = await tryFetch(url);
    if (html) {
      sourceUrl = url;
      break;
    }
  }

  if (!html) {
    throw new Error(
      `No devotional found for ${date}. None of the URL patterns returned valid content.`
    );
  }

  const $ = cheerio.load(html);

  // --- Extract title ---
  const title =
    $("h1.entry-title").first().text().trim() ||
    $("h2.wp-block-heading").first().text().trim() ||
    "Untitled";

  // --- Build an ordered list of ALL content nodes (both <h2> and <p>) in order ---
  // This is the key fix: we walk through every element in document order
  // so <h2> section headers (MESSAGE, KEY POINT, HYMN) are not missed
  const contentNodes = [];

  $("div.et_pb_text_inner").each((_, container) => {
    $(container)
      .children()
      .each((_, el) => {
        const tagName = (el.tagName || "").toLowerCase();
        if (tagName === "h2" || tagName === "p") {
          const text = $(el).text().trim();
          if (text.length > 0) {
            contentNodes.push({ tag: tagName, text });
          }
        }
      });
  });

  // Fallback: if et_pb_text_inner didn't work, try entry-content
  if (contentNodes.length === 0) {
    $("div.entry-content")
      .children()
      .each((_, el) => {
        const tagName = (el.tagName || "").toLowerCase();
        if (tagName === "h2" || tagName === "p") {
          const text = $(el).text().trim();
          if (text.length > 0) {
            contentNodes.push({ tag: tagName, text });
          }
        }
      });
  }

  // Deduplicate consecutive identical entries
  const nodes = [];
  for (const node of contentNodes) {
    if (nodes.length === 0 || nodes[nodes.length - 1].text !== node.text) {
      nodes.push(node);
    }
  }

  if (nodes.length === 0) {
    throw new Error("Page was fetched but no content nodes were extracted.");
  }

  // --- Parse into structured sections ---
  const result = {
    date,
    title,
    topic: "",
    memorise: { verse: "", reference: "" },
    read: { reference: "", verses: [] },
    bibleInOneYear: "",
    message: [],
    keyPoint: "",
    hymn: { title: "", verses: [] },
    prayer: "",
    source: sourceUrl,
  };

  let currentSection = "unknown";
  let readVerses = [];
  let messageLines = [];
  let hymnLines = [];

  for (const { tag, text: p } of nodes) {
    // --- H2 tags are ALWAYS section headers — handle them first ---
    if (tag === "h2") {
      if (/MESSAGE/i.test(p)) {
        currentSection = "message";
      } else if (/KEY POINT/i.test(p)) {
        currentSection = "keyPoint";
      } else if (/HYMN/i.test(p)) {
        currentSection = "hymn";
        const hymnTitleMatch = p.match(/HYMN\s*\d*\s*[–\-]?\s*(.*)/i);
        if (hymnTitleMatch) {
          result.hymn.title = hymnTitleMatch[1].trim();
        }
      }
      // h2 tags are only headers, skip to next node
      continue;
    }

    // --- From here on, tag === "p" ---

    // Skip known noise
    if (
      p.startsWith("Click HERE") ||
      p.startsWith("Also Read:") ||
      p.startsWith("Accessing the Devotional") ||
      p.startsWith("Flatimes Notice Board") ||
      p.includes("Open Heaven book") ||
      p.includes("info@rccg.org") ||
      p.startsWith("Posted by") ||
      p === "Share:"
    ) {
      if (p.includes("Lord Jesus, come into my life")) {
        result.prayer = p;
      }
      continue;
    }

    // --- TOPIC (sometimes inside a <p>) ---
    const topicMatch = p.match(/Open Heaven.*TOPIC\s*[–\-]?\s*(.*)/i);
    if (topicMatch) {
      result.topic = topicMatch[1].replace(/Open Heaven book/i, "").trim();
      currentSection = "topic";
      continue;
    }

    // --- MEMORISE ---
    if (/^MEMORISE:/i.test(p)) {
      currentSection = "memorise";
      const cleaned = p.replace(/^MEMORISE:\s*/i, "").trim();
      const refMatch = cleaned.match(
        /[–\-]\s*([A-Z][a-z]+\s[\d:]+[-\d]*\s*\([A-Z]+\))\s*$/
      );
      if (refMatch) {
        result.memorise.reference = refMatch[1].trim();
        result.memorise.verse = cleaned.replace(refMatch[0], "").trim();
      } else {
        result.memorise.verse = cleaned;
      }
      continue;
    }

    // --- READ ---
    if (/^READ:/i.test(p)) {
      currentSection = "read";
      result.read.reference = p.replace(/^READ:\s*/i, "").trim();
      continue;
    }

    // Read verses (lines starting with a number like "1 And the children...")
    if (currentSection === "read" && /^\d+\s/.test(p)) {
      readVerses.push(p);
      continue;
    }

    // --- BIBLE IN ONE YEAR ---
    if (/^BIBLE IN ONE YEAR:/i.test(p)) {
      result.bibleInOneYear = p.replace(/^BIBLE IN ONE YEAR:\s*/i, "").trim();
      currentSection = "bible";
      continue;
    }

    // --- MESSAGE / KEY POINT / HYMN inside <p> (fallback if not caught by h2) ---
    if (/Open Heaven.*MESSAGE/i.test(p)) {
      currentSection = "message";
      continue;
    }
    if (/Open Heaven.*KEY POINT/i.test(p)) {
      currentSection = "keyPoint";
      continue;
    }
    if (/Open Heaven.*HYMN/i.test(p)) {
      currentSection = "hymn";
      const hymnTitleMatch = p.match(/HYMN\s*\d*\s*[–\-]?\s*(.*)/i);
      if (hymnTitleMatch) {
        result.hymn.title = hymnTitleMatch[1].trim();
      }
      continue;
    }

    // --- Salvation prayer ---
    if (
      p.includes("Lord Jesus, come into my life") ||
      p.includes("I accept You as my Lord")
    ) {
      result.prayer = p;
      continue;
    }

    // --- Assign paragraph to current section ---
    switch (currentSection) {
      case "message":
        messageLines.push(p);
        break;
      case "keyPoint":
        if (!result.keyPoint) result.keyPoint = p;
        currentSection = "afterKeyPoint";
        break;
      case "hymn":
        hymnLines.push(p);
        break;
      default:
        break;
    }
  }

  result.read.verses = readVerses;
  result.message = messageLines;
  result.hymn.verses = hymnLines;

  return result;
};

module.exports = { scrapeOpenHeavensByDate };