// Names for the built-in scenes' characters in each language, so a scene's
// people have names that fit the language they're speaking (the From
// language). Keys match the speaker keys in the scene files; roles such as
// the waiter are in ROLE_NAMES below. Each character keeps the same
// gender in every language, since some sentences depend on it. A name in a
// non-Latin script is written as [native, romanized].

const CHARACTER_NAMES = {
  // The café's and the train station's Lucía (female).
  lucia: {
    en: "Lucy", es: "Lucía", fr: "Léa", de: "Lena", it: "Giulia", pt: "Beatriz",
    hi: ["प्रिया", "Priya"], zh: ["小雨", "Xiǎoyǔ"], ar: ["ليلى", "Layla"], ru: ["Маша", "Masha"],
    ja: ["結衣", "Yui"], ko: ["지우", "Jiu"], bn: ["রিয়া", "Riya"], ur: ["عائشہ", "Ayesha"],
    id: "Putri", tr: "Elif", vi: "Lan", nl: "Emma", pl: "Zosia", sw: "Amina",
    ta: ["பிரியா", "Priya"], ml: ["അനു", "Anu"], te: ["శ్రావ్య", "Sravya"], kn: ["ಅನನ್ಯ", "Ananya"],
    gu: ["ધ્રુવી", "Dhruvi"], fa: ["سارا", "Sara"], el: ["Μαρία", "Maria"], sv: "Elsa", he: ["נועה", "Noa"],
  },
  // The café's Mateo (male).
  mateo: {
    en: "Matt", es: "Mateo", fr: "Mathis", de: "Lukas", it: "Matteo", pt: "Mateus",
    hi: ["आरव", "Aarav"], zh: ["浩然", "Hàorán"], ar: ["عمر", "Omar"], ru: ["Миша", "Misha"],
    ja: ["陽翔", "Haruto"], ko: ["민준", "Minjun"], bn: ["অর্ক", "Arko"], ur: ["علی", "Ali"],
    id: "Budi", tr: "Emre", vi: "Minh", nl: "Daan", pl: "Kuba", sw: "Juma",
    ta: ["அருண்", "Arun"], ml: ["അർജുൻ", "Arjun"], te: ["కిరణ్", "Kiran"], kn: ["ಆದಿತ್ಯ", "Aditya"],
    gu: ["હર્ષ", "Harsh"], fa: ["آرش", "Arash"], el: ["Νίκος", "Nikos"], sv: "Oskar", he: ["איתי", "Itai"],
  },
  // The doctor's patient, Sofía (female).
  sofia: {
    en: "Sophie", es: "Sofía", fr: "Chloé", de: "Sophie", it: "Sofia", pt: "Sofia",
    hi: ["अनन्या", "Ananya"], zh: ["思琪", "Sīqí"], ar: ["نور", "Nour"], ru: ["Соня", "Sonya"],
    ja: ["さくら", "Sakura"], ko: ["서연", "Seoyeon"], bn: ["তৃষা", "Trisha"], ur: ["زینب", "Zainab"],
    id: "Sari", tr: "Zeynep", vi: "Hoa", nl: "Sophie", pl: "Ola", sw: "Neema",
    ta: ["மீனா", "Meena"], ml: ["മീര", "Meera"], te: ["దివ్య", "Divya"], kn: ["ಸ್ನೇಹಾ", "Sneha"],
    gu: ["નિશા", "Nisha"], fa: ["نازنین", "Nazanin"], el: ["Ελένη", "Eleni"], sv: "Maja", he: ["מאיה", "Maya"],
  },
  // The doctor, Dr. Ramos (male), written the way each language addresses a doctor.
  doctor: {
    en: "Dr. Reed", es: "Dr. Ramos", fr: "Dr Martin", de: "Dr. Weber", it: "Dott. Rossi", pt: "Dr. Souza",
    hi: ["डॉ. शर्मा", "Dr. Sharma"], zh: ["王医生", "Wáng yīshēng"], ar: ["د. حسن", "Dr. Hassan"], ru: ["доктор Иванов", "doktor Ivanov"],
    ja: ["田中先生", "Tanaka-sensei"], ko: ["김 선생님", "Kim seonsaengnim"], bn: ["ডা. সেন", "Dr. Sen"], ur: ["ڈاکٹر خان", "Dr. Khan"],
    id: "Dr. Santoso", tr: "Dr. Yılmaz", vi: "Bác sĩ Nguyễn", nl: "Dr. de Vries", pl: "dr Kowalski", sw: "Dkt. Otieno",
    ta: ["டாக்டர் ராமன்", "Doctor Raman"], ml: ["ഡോ. മേനോൻ", "Dr. Menon"], te: ["డా. రెడ్డి", "Dr. Reddy"], kn: ["ಡಾ. ರಾವ್", "Dr. Rao"],
    gu: ["ડૉ. પટેલ", "Dr. Patel"], fa: ["دکتر رضایی", "Doktor Rezaei"], el: ["Δρ. Παπαδόπουλος", "Dr. Papadopoulos"], sv: "Dr. Lindberg", he: ["ד\"ר כהן", "Dr. Cohen"],
  },
  // Asking for directions: Ana (female).
  ana: {
    en: "Anna", es: "Ana", fr: "Manon", de: "Anna", it: "Chiara", pt: "Ana",
    hi: ["नेहा", "Neha"], zh: ["晓梅", "Xiǎoméi"], ar: ["سارة", "Sara"], ru: ["Аня", "Anya"],
    ja: ["美咲", "Misaki"], ko: ["하은", "Haeun"], bn: ["মিতা", "Mita"], ur: ["سارہ", "Sara"],
    id: "Dewi", tr: "Ayşe", vi: "Mai", nl: "Lotte", pl: "Ania", sw: "Zawadi",
    ta: ["கவியா", "Kaviya"], ml: ["ലക്ഷ്മി", "Lakshmi"], te: ["లావణ్య", "Lavanya"], kn: ["ಪೂಜಾ", "Pooja"],
    gu: ["કાજલ", "Kajal"], fa: ["مریم", "Maryam"], el: ["Κατερίνα", "Katerina"], sv: "Ebba", he: ["תמר", "Tamar"],
  },
  // Asking for directions: Tomás (male).
  tomas: {
    en: "Tom", es: "Tomás", fr: "Hugo", de: "Jonas", it: "Tommaso", pt: "Thiago",
    hi: ["रोहन", "Rohan"], zh: ["子轩", "Zǐxuān"], ar: ["يوسف", "Youssef"], ru: ["Дима", "Dima"],
    ja: ["蓮", "Ren"], ko: ["도윤", "Doyun"], bn: ["রাহুল", "Rahul"], ur: ["حمزہ", "Hamza"],
    id: "Rizki", tr: "Mert", vi: "Nam", nl: "Sem", pl: "Tomek", sw: "Baraka",
    ta: ["கார்த்திக்", "Karthik"], ml: ["രാഹുൽ", "Rahul"], te: ["సాయి", "Sai"], kn: ["ಕಿರಣ್", "Kiran"],
    gu: ["જય", "Jay"], fa: ["امید", "Omid"], el: ["Γιώργος", "Giorgos"], sv: "Axel", he: ["יונתן", "Yonatan"],
  },
  // The train station's Diego (male).
  diego: {
    en: "Jake", es: "Diego", fr: "Lucas", de: "Felix", it: "Luca", pt: "Diogo",
    hi: ["अर्जुन", "Arjun"], zh: ["明杰", "Míngjié"], ar: ["كريم", "Karim"], ru: ["Илья", "Ilya"],
    ja: ["大輝", "Daiki"], ko: ["준호", "Junho"], bn: ["সৌরভ", "Sourav"], ur: ["بلال", "Bilal"],
    id: "Agus", tr: "Can", vi: "Huy", nl: "Bram", pl: "Bartek", sw: "Hassani",
    ta: ["விஜய்", "Vijay"], ml: ["വിഷ്ണു", "Vishnu"], te: ["రవి", "Ravi"], kn: ["ಸಂದೀಪ್", "Sandeep"],
    gu: ["મિહિર", "Mihir"], fa: ["کیان", "Kian"], el: ["Κώστας", "Kostas"], sv: "Liam", he: ["עומר", "Omer"],
  },
};

// The built-in scenes' roles in each language. Keys match the speaker keys;
// the English label is the scene's own (Waiter, Receptionist, Ticket agent).
const ROLE_NAMES = {
  waiter: {
    es: "Camarero", fr: "Serveur", de: "Kellner", it: "Cameriere", pt: "Garçom", hi: "वेटर", zh: "服务员",
    ar: "نادل", ru: "Официант", ja: "店員", ko: "종업원", bn: "ওয়েটার", ur: "ویٹر", id: "Pelayan", tr: "Garson",
    vi: "Phục vụ", nl: "Ober", pl: "Kelner", sw: "Mhudumu", ta: "பணியாளர்", ml: "വെയിറ്റർ", te: "వెయిటర్",
    kn: "ಮಾಣಿ", gu: "વેઇટર", fa: "گارسون", el: "Σερβιτόρος", sv: "Servitör", he: "מלצר",
  },
  receptionist: {
    es: "Recepcionista", fr: "Réceptionniste", de: "Rezeption", it: "Accettazione", pt: "Recepcionista",
    hi: "रिसेप्शनिस्ट", zh: "前台", ar: "موظف الاستقبال", ru: "Регистратура", ja: "受付", ko: "접수원",
    bn: "রিসেপশনিস্ট", ur: "استقبالیہ", id: "Resepsionis", tr: "Resepsiyon", vi: "Lễ tân", nl: "Receptie",
    pl: "Rejestracja", sw: "Mpokezi", ta: "வரவேற்பாளர்", ml: "റിസപ്ഷനിസ്റ്റ്", te: "రిసెప్షనిస్ట్",
    kn: "ಸ್ವಾಗತಕಾರ", gu: "રિસેપ્શનિસ્ટ", fa: "پذیرش", el: "Υποδοχή", sv: "Receptionen", he: "קבלה",
  },
  agent: {
    es: "Taquillero", fr: "Guichetier", de: "Schalterbeamter", it: "Bigliettaio", pt: "Bilheteiro",
    hi: "टिकट क्लर्क", zh: "售票员", ar: "موظف التذاكر", ru: "Кассир", ja: "駅員", ko: "매표원",
    bn: "টিকিট বিক্রেতা", ur: "ٹکٹ کلرک", id: "Petugas tiket", tr: "Gişe görevlisi", vi: "Nhân viên bán vé",
    nl: "Loketmedewerker", pl: "Kasjer", sw: "Karani wa tiketi", ta: "டிக்கெட் ஊழியர்", ml: "ടിക്കറ്റ് ക്ലർക്ക്",
    te: "టికెట్ క్లర్క్", kn: "ಟಿಕೆಟ್ ಗುಮಾಸ್ತ", gu: "ટિકિટ ક્લાર્ક", fa: "مسئول فروش بلیت", el: "Ταμίας",
    sv: "Biljettförsäljare", he: "קופאי",
  },
};

// How a character is labeled: the native name, with its romanized form for
// a non-Latin script so anyone can read who's talking. A role is in the
// language itself with its English meaning: "वेटर (Waiter)", "Serveur (Waiter)".
function characterLabel(key, language, englishLabel = "") {
  const name = CHARACTER_NAMES[key]?.[language];
  if (name) {
    return Array.isArray(name) ? `${name[0]} (${name[1]})` : name;
  }
  const role = ROLE_NAMES[key]?.[language];
  return role && englishLabel ? `${role} (${englishLabel})` : null;
}

// The name in Latin letters, for English text such as a scene's description.
function characterLatinName(key, language) {
  const name = CHARACTER_NAMES[key]?.[language];
  if (!name) {
    return null;
  }
  return Array.isArray(name) ? name[1] : name;
}

// A built-in scene with its characters' names for `language`: speaker labels,
// and "{key}" placeholders in its description. Scenes without named
// characters (custom scenes, clips) come back unchanged. The result remembers
// the unnamed scene, so changing language starts again from it.
function sceneWithNames(someScene, language) {
  const unnamed = someScene.unnamed || someScene;
  const hasNamedCharacters = Object.keys(unnamed.speakers || {}).some((key) => CHARACTER_NAMES[key] || ROLE_NAMES[key]);
  if (!hasNamedCharacters || unnamed.languages) {
    return someScene;
  }
  if (someScene.namedFor === language) {
    return someScene;
  }
  const speakers = Object.fromEntries(
    Object.entries(unnamed.speakers).map(([key, speaker]) => [
      key,
      { ...speaker, name: characterLabel(key, language, speaker.name) || speaker.name },
    ]),
  );
  const description = unnamed.description.replace(/\{(\w+)\}/g, (match, key) => characterLatinName(key, language) || match);
  return { ...unnamed, speakers, description, unnamed, namedFor: language };
}
