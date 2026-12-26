const VOWELS: Record<string, string> = {
  अ: "a",
  आ: "aa",
  इ: "i",
  ई: "ee",
  उ: "u",
  ऊ: "oo",
  ऋ: "ri",
  ए: "e",
  ऐ: "ai",
  ओ: "o",
  औ: "au",
  ऑ: "o",
  ऍ: "e",
};

const MATRAS: Record<string, string> = {
  "ा": "a",
  "ि": "i",
  "ी": "ee",
  "ु": "u",
  "ू": "oo",
  "ृ": "ri",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ॉ": "o",
  "ॅ": "e",
};

const CONSONANTS: Record<string, string> = {
  क: "k",
  ख: "kh",
  ग: "g",
  घ: "gh",
  ङ: "ng",
  च: "ch",
  छ: "chh",
  ज: "j",
  झ: "jh",
  ञ: "ny",
  ट: "t",
  ठ: "th",
  ड: "d",
  ढ: "dh",
  ण: "n",
  त: "t",
  थ: "th",
  द: "d",
  ध: "dh",
  न: "n",
  प: "p",
  फ: "ph",
  ब: "b",
  भ: "bh",
  म: "m",
  य: "y",
  र: "r",
  ल: "l",
  व: "v",
  श: "sh",
  ष: "sh",
  स: "s",
  ह: "h",
  ळ: "l",
};

const NUKTA_MAP: Record<string, string> = {
  क: "q",
  ख: "kh",
  ग: "gh",
  ज: "z",
  ड: "r",
  ढ: "rh",
  फ: "f",
  य: "y",
};

const DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9",
};

// Common English food/ordering loanwords & frequent Hindi words for clean Hinglish spelling
const WORD_OVERRIDES: Record<string, string> = {
  ऑर्डर: "order",
  आर्डर: "order",
  स्पाइसी: "spicy",
  वेज: "veg",
  नॉनवेज: "nonveg",
  बिरयानी: "biryani",
  पनीर: "paneer",
  बटर: "butter",
  मसाला: "masala",
  टिक्का: "tikka",
  चिकन: "chicken",
  डोसा: "dosa",
  इडली: "idli",
  पिज़्ज़ा: "pizza",
  पिज्जा: "pizza",
  बर्गर: "burger",
  नूडल्स: "noodles",
  चाइनीज़: "chinese",
  चाइनीज: "chinese",
  फ्राइड: "fried",
  फ्राईड: "fried",
  राइस: "rice",
  सूप: "soup",
  मोमोस: "momos",
  रोल: "roll",
  सैंडविच: "sandwich",
  डेज़र्ट: "dessert",
  डेजर्ट: "dessert",
  कॉम्बो: "combo",
  कार्ट: "cart",
  प्रिव्यू: "preview",
  प्रीव्यू: "preview",
  कन्फर्म: "confirm",
  कंफर्म: "confirm",
  कैंसल: "cancel",
  ट्रैक: "track",
  स्टेटस: "status",
  मेनू: "menu",
  बजट: "budget",
  रेस्टोरेंट: "restaurant",
  ऐड: "add",
  रिमूव: "remove",
  लंच: "lunch",
  डिनर: "dinner",
  ब्रेकफास्ट: "breakfast",
  लाइट: "light",
  टेस्टी: "tasty",
  अंडर: "under",
  रुपये: "rupees",
  रुपए: "rupees",
  मिनट: "minutes",
  जैन: "jain",
  पीनट: "peanut",
  डेयरी: "dairy",
  ग्लूटेन: "gluten",
  सोय: "soy",
  एग: "egg",
  कुछ: "kuch",
  हाँ: "haan",
  हां: "haan",
  नहीं: "nahi",
  कर: "kar",
  करो: "karo",
  करदो: "kardo",
  दिखाओ: "dikhao",
  मंगवाओ: "mangwao",
  चाहिए: "chahiye",
  मेरा: "mera",
  मेरी: "meri",
  मेरे: "mere",
  अंदर: "andar",
  के: "ke",
  की: "ki",
  का: "ka",
  में: "mein",
  हूँ: "hoon",
  हूं: "hoon",
  है: "hai",
  हैं: "hain",
  और: "aur",
  बिना: "bina",
  प्लीज़: "please",
  प्लीज: "please",
};

function transliterateWord(word: string): string {
  if (WORD_OVERRIDES[word]) return WORD_OVERRIDES[word];

  let out = "";
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (DIGITS[ch]) {
      out += DIGITS[ch];
      continue;
    }
    if (VOWELS[ch]) {
      out += VOWELS[ch];
      continue;
    }
    if (CONSONANTS[ch]) {
      let base = CONSONANTS[ch];
      if (word[i + 1] === "़") {
        base = NUKTA_MAP[ch] ?? base;
        i++;
      }
      const next = word[i + 1];
      if (next === "्") {
        out += base;
        i++;
        continue;
      }
      if (next && MATRAS[next]) {
        out += base + MATRAS[next];
        i++;
        continue;
      }
      const isEnd =
        i === word.length - 1 ||
        (i === word.length - 2 && ["ं", "ँ", "ः"].includes(word[i + 1]));
      out += isEnd && out.length > 0 ? base : `${base}a`;
      continue;
    }
    if (ch === "ं" || ch === "ँ") {
      out += "n";
      continue;
    }
    if (ch === "ः") {
      out += "h";
      continue;
    }
    if (ch === "।") {
      out += ".";
      continue;
    }
    out += ch;
  }
  return out;
}

/** Converts Devanagari words into readable Romanized Hinglish while preserving English/numbers. */
export function toHinglish(text: string): string {
  return text.replace(/[\u0900-\u097F]+/g, (word) => transliterateWord(word));
}
