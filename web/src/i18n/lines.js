// Every line the nurse (Aarogya) says on screen, keyed "<Screen>.<what>".
// Plain JS so the server can use it too (typed nurse chat fallback).
//
// Shape: { en: 'English', te: { latin, native }, hi: { latin, native }, ta?: {...} }
// Vars in {braces}: {name} patient first name, {doctor}, {time}, {room}, {store}.
// Missing languages fall back to English. Builders: add keys here (additive) for new bubbles.

export const NURSE_LINES = {
  // Talk / TypeChat (scripted intake; the wireframe's Talk.dc.html scripts)
  'Talk.greet': {
    en: 'Hi {name}, what happened?',
    te: { latin: 'Cheppandi {name} garu, em ayyindi?', native: 'చెప్పండి {name} గారు, ఏమైంది?' },
    hi: { latin: 'Bataiye {name} ji, kya hua?', native: 'बताइए {name} जी, क्या हुआ?' },
    ta: { latin: 'Sollunga {name} sir, enna aachu?', native: 'சொல்லுங்க {name} சார், என்ன ஆச்சு?' },
  },
  'Talk.feverHow': {
    en: 'Oh no. How high is the fever?',
    te: { latin: 'Ayyo. Fever entha undi, chusara?', native: 'అయ్యో. ఫీవర్ ఎంత ఉంది, చూశారా?' },
    hi: { latin: 'Oho. Fever kitna hai, check kiya?', native: 'ओहो. फीवर कितना है, चेक किया?' },
    ta: { latin: 'Aiyo. Fever evvalavu irukku, paathingala?', native: 'ஐயோ. ஃபீவர் எவ்வளவு இருக்கு, பாத்தீங்களா?' },
  },
  'Talk.anythingElse': {
    en: 'Anything else? Cough or body pain?',
    te: { latin: 'Inka emaina unda? Daggu, body pains?', native: 'ఇంకా ఏమైనా ఉందా? దగ్గు, బాడీ పెయిన్స్?' },
    hi: { latin: 'Aur kuch? Khansi ya body pain?', native: 'और कुछ? खांसी या बॉडी पेन?' },
    ta: { latin: 'Vera edhavadhu irukka? Irumal, body pain?', native: 'வேற எதாவது இருக்கா? இருமல், பாடி பெயின்?' },
  },
  'Talk.bpSugar': {
    en: 'Any BP, sugar or regular medicines?',
    te: { latin: 'BP, sugar lantivi emaina unnaya?', native: 'బీపీ, షుగర్ లాంటివి ఏమైనా ఉన్నాయా?' },
    hi: { latin: 'BP ya sugar jaisi koi problem hai?', native: 'बीपी या शुगर जैसी कोई प्रॉब्लम है?' },
    ta: { latin: 'BP, sugar maadhiri edhavadhu irukka?', native: 'பீபி, சுகர் மாதிரி எதாவது இருக்கா?' },
  },
  'Talk.done': {
    en: 'Okay. Finding a General Medicine doctor.',
    te: { latin: 'Sare. General Medicine doctor ni chupisthanu.', native: 'సరే. జనరల్ మెడిసిన్ డాక్టర్ ని చూపిస్తాను.' },
    hi: { latin: 'Theek hai. General Medicine doctor dikhati hoon.', native: 'ठीक है. जनरल मेडिसिन डॉक्टर दिखाती हूँ.' },
    ta: { latin: 'Sari. General Medicine doctor kaatren.', native: 'சரி. ஜெனரல் மெடிசின் டாக்டர் காட்டறேன்.' },
  },
  'Talk.sinceWhen': {
    en: 'Since when?',
    te: { latin: 'Eppati nunchi?', native: 'ఎప్పటి నుంచి?' },
    hi: { latin: 'Kab se?', native: 'कब से?' },
    ta: { latin: 'Eppolirundhu?', native: 'எப்போலிருந்து?' },
  },
  'AddReport.intro': {
    en: 'Add your reports here. The doctor sees them before the call.',
    te: { latin: 'Mee reports ikkada pettandi. Doctor call ki mundu chustaru.', native: 'మీ రిపోర్ట్స్ ఇక్కడ పెట్టండి. డాక్టర్ కాల్ కి ముందు చూస్తారు.' },
    hi: { latin: 'Apni reports yahan daaliye. Doctor call se pehle dekhenge.', native: 'अपनी रिपोर्ट्स यहाँ डालिए. डॉक्टर कॉल से पहले देखेंगे.' },
  },
  'Address.intro': {
    en: 'Tell me your address. I will send them home.',
    te: { latin: 'Mee address cheppandi. Intiki pampisthanu.', native: 'మీ అడ్రస్ చెప్పండి. ఇంటికి పంపిస్తాను.' },
    hi: { latin: 'Apna address bataiye. Ghar bhej dungi.', native: 'अपना एड्रेस बताइए. घर भेज दूँगी.' },
  },
  'Area.intro': {
    en: 'Say the name of your area, or type it.',
    te: { latin: 'Mee area peru cheppandi, leda type cheyandi.', native: 'మీ ఏరియా పేరు చెప్పండి, లేదా టైప్ చేయండి.' },
    hi: { latin: 'Apne area ka naam bataiye, ya type kijiye.', native: 'अपने एरिया का नाम बताइए, या टाइप कीजिए.' },
  },
  'CheckIn.show': {
    en: 'Show this QR at the reception.',
    te: { latin: 'Ee QR reception lo chupinchandi.', native: 'ఈ QR రిసెప్షన్ లో చూపించండి.' },
    hi: { latin: 'Yeh QR reception par dikhaiye.', native: 'यह QR रिसेप्शन पर दिखाइए.' },
  },
  'CheckInHelp.ask': {
    en: 'Ask anyone: where is the reception? Show them this code.',
    te: { latin: 'Evarinaina adagandi: reception ekkada? Ee code chupinchandi.', native: 'ఎవరినైనా అడగండి: రిసెప్షన్ ఎక్కడ? ఈ కోడ్ చూపించండి.' },
    hi: { latin: 'Kisi se bhi poochiye: reception kahan hai? Yeh code dikhaiye.', native: 'किसी से भी पूछिए: रिसेप्शन कहाँ है? यह कोड दिखाइए.' },
  },
  'Consent.record': {
    en: "I will record the doctor's call. Is that okay with you?",
    te: { latin: 'Doctor call ni nenu record chesthanu. Meeku okay na?', native: 'డాక్టర్ కాల్ ని నేను రికార్డ్ చేస్తాను. మీకు ఓకే నా?' },
    hi: { latin: 'Doctor call main record karungi. Aapko theek hai?', native: 'डॉक्टर कॉल मैं रिकॉर्ड करूँगी. आपको ठीक है?' },
  },
  'Emergency.call108': {
    en: "Don't panic, {name}. Call 108 right now.",
    te: { latin: 'Kangaru padakandi {name} garu. Ippude 108 ki call cheyandi.', native: 'కంగారు పడకండి {name} గారు. ఇప్పుడే 108 కి కాల్ చేయండి.' },
    hi: { latin: 'Ghabraiye mat {name} ji. Abhi 108 par call kijiye.', native: 'घबराइए मत {name} जी. अभी 108 पर कॉल कीजिए.' },
  },
  'Finding.searching': {
    en: 'I am looking for a medical store nearby.',
    te: { latin: 'Daggarlo medical store vethukuthunnanu.', native: 'దగ్గర్లో మెడికల్ స్టోర్ వెతుకుతున్నాను.' },
    hi: { latin: 'Paas mein medical store dhoondh rahi hoon.', native: 'पास में मेडिकल स्टोर ढूँढ रही हूँ.' },
  },
  'HLocation.ask': {
    en: 'I will show hospitals near you. I need your location.',
    te: { latin: 'Daggarlo hospitals chupisthanu. Mee location kavali.', native: 'దగ్గర్లో హాస్పిటల్స్ చూపిస్తాను. మీ లొకేషన్ కావాలి.' },
    hi: { latin: 'Paas ke hospitals dikhati hoon. Aapki location chahiye.', native: 'पास के हॉस्पिटल्स दिखाती हूँ. आपकी लोकेशन चाहिए.' },
  },
  'Handoff.meet': {
    en: 'Okay {name}. Please talk to this doctor.',
    te: { latin: 'Sare {name} garu. Ee doctor tho matladandi.', native: 'సరే {name} గారు. ఈ డాక్టర్ తో మాట్లాడండి.' },
    hi: { latin: 'Theek hai {name} ji. In doctor se baat kijiye.', native: 'ठीक है {name} जी. इन डॉक्टर से बात कीजिए.' },
  },
  'Location.ask': {
    en: 'I will order the medicines. I need your location.',
    te: { latin: 'Medicines nenu order chesthanu. Mee location kavali.', native: 'మెడిసిన్స్ నేను ఆర్డర్ చేస్తాను. మీ లొకేషన్ కావాలి.' },
    hi: { latin: 'Dawaiyan main order karungi. Aapki location chahiye.', native: 'दवाइयाँ मैं ऑर्डर करूँगी. आपकी लोकेशन चाहिए.' },
  },
  'Missed.again': {
    en: "You missed the doctor's call. Shall I ask them to call again?",
    te: { latin: 'Doctor call miss ayyindi. Malli call cheyamantara?', native: 'డాక్టర్ కాల్ మిస్ అయ్యింది. మళ్ళీ కాల్ చేయమంటారా?' },
    hi: { latin: 'Doctor ki call chhoot gayi. Phir se call karwaun?', native: 'डॉक्टर की कॉल छूट गई. फिर से कॉल करवाऊँ?' },
  },
  'MySummary.check': {
    en: 'This is what I will tell the doctor. Is it right?',
    te: { latin: 'Doctor ki idi cheptanu. Sariga unda?', native: 'డాక్టర్ కి ఇది చెప్తాను. సరిగ్గా ఉందా?' },
    hi: { latin: 'Doctor ko yeh bataungi. Sahi hai?', native: 'डॉक्टर को यह बताऊँगी. सही है?' },
  },
  'NewTime.busy': {
    en: 'The doctor is busy right now. They will call at {time}. Is that okay?',
    te: { latin: 'Doctor ippudu busy ga unnaru. {time} ki call chestharu. Okay na?', native: 'డాక్టర్ ఇప్పుడు బిజీ గా ఉన్నారు. {time} కి కాల్ చేస్తారు. ఓకే నా?' },
    hi: { latin: 'Doctor abhi busy hain. {time} baje call karenge. Theek hai?', native: 'डॉक्टर अभी बिज़ी हैं. {time} बजे कॉल करेंगे. ठीक है?' },
  },
  'OrderTrack.onWay': {
    en: 'Your medicines are on the way.',
    te: { latin: 'Mee medicines daarilo unnayi.', native: 'మీ మెడిసిన్స్ దారిలో ఉన్నాయి.' },
    hi: { latin: 'Aapki dawaiyan raaste mein hain.', native: 'आपकी दवाइयाँ रास्ते में हैं.' },
  },
  'Preparing.writing': {
    en: 'The call is over. The doctor is writing your prescription.',
    te: { latin: 'Call ayipoindi. Doctor mee prescription rasthunnaru.', native: 'కాల్ అయిపోయింది. డాక్టర్ మీ ప్రిస్క్రిప్షన్ రాస్తున్నారు.' },
    hi: { latin: 'Call khatam ho gayi. Doctor aapka prescription likh rahe hain.', native: 'कॉल खत्म हो गई. डॉक्टर आपका प्रिस्क्रिप्शन लिख रहे हैं.' },
  },
  'Reminders.remind': {
    en: 'I will remind you when it is time for your medicines.',
    te: { latin: 'Mandula time ki nenu gurthu chesthanu.', native: 'మందుల టైమ్ కి నేను గుర్తు చేస్తాను.' },
    hi: { latin: 'Dawai ke time par main yaad dilaungi.', native: 'दवाई के टाइम पर मैं याद दिलाऊँगी.' },
  },
  'StoreOptions.split': {
    en: '{store} has only one medicine. Another store has both.',
    te: { latin: '{store} lo okate mandu undi. Inko store lo rendu unnayi.', native: '{store} లో ఒకటే మందు ఉంది. ఇంకో స్టోర్ లో రెండు ఉన్నాయి.' },
    hi: { latin: '{store} mein sirf ek dawai hai. Doosre store mein dono hain.', native: '{store} में सिर्फ एक दवाई है. दूसरे स्टोर में दोनों हैं.' },
  },
  'Turn.go': {
    en: '{name}, it is your turn. Please go to Room {room}.',
    te: { latin: '{name} garu, mee turn vachindi. Room {room} ki vellandi.', native: '{name} గారు, మీ టర్న్ వచ్చింది. రూమ్ {room} కి వెళ్ళండి.' },
    hi: { latin: '{name} ji, aapki baari aa gayi. Room {room} mein jaiye.', native: '{name} जी, आपकी बारी आ गई. रूम {room} में जाइए.' },
  },
  'VisitPending.calling': {
    en: 'I am calling the hospital. Please wait a moment.',
    te: { latin: 'Hospital ki nenu call chesthunnanu. Konchem agandi.', native: 'హాస్పిటల్ కి నేను కాల్ చేస్తున్నాను. కొంచెం ఆగండి.' },
    hi: { latin: 'Main hospital ko call kar rahi hoon. Thoda rukiye.', native: 'मैं हॉस्पिटल को कॉल कर रही हूँ. थोड़ा रुकिए.' },
  },
  'AfterCall.bookAsk': {
    en: 'Shall I book it?',
    te: { latin: 'Book cheyyana?', native: 'బుక్ చేయనా?' },
    hi: { latin: 'Book kar doon?', native: 'बुक कर दूँ?' },
  },
  // pharmacy-desk: OrderTrack bubble for the other order states (on the way = OrderTrack.onWay)
  'OrderTrack.placed': {
    en: 'The store is checking your prescription.',
    te: { latin: 'Store vaallu mee prescription check chesthunnaru.', native: 'స్టోర్ వాళ్ళు మీ ప్రిస్క్రిప్షన్ చెక్ చేస్తున్నారు.' },
    hi: { latin: 'Store aapka prescription check kar raha hai.', native: 'स्टोर आपका प्रिस्क्रिप्शन चेक कर रहा है.' },
  },
  'OrderTrack.delivered': {
    en: 'Your medicines are delivered. Take them on time.',
    te: { latin: 'Mee medicines vachesayi. Time ki vesukondi.', native: 'మీ మెడిసిన్స్ వచ్చేశాయి. టైమ్ కి వేసుకోండి.' },
    hi: { latin: 'Aapki dawaiyan aa gayi. Time par lijiye.', native: 'आपकी दवाइयाँ आ गईं. टाइम पर लीजिए.' },
  },
  'OrderTrack.cancelled': {
    en: 'This order is cancelled.',
    te: { latin: 'Ee order cancel ayyindi.', native: 'ఈ ఆర్డర్ క్యాన్సిల్ అయ్యింది.' },
    hi: { latin: 'Yeh order cancel ho gaya.', native: 'यह ऑर्डर कैंसिल हो गया.' },
  },
};

/**
 * Put the patient's first name into a line. With no name the line reads as a neutral greeting:
 * the name and its honorific go ("Cheppandi {name} garu, em ayyindi?" → "Cheppandi, em ayyindi?",
 * "{name}, it is your turn" → "It is your turn").
 */
export function fillName(text, name) {
  const s = String(text ?? '');
  const n = String(name ?? '').trim();
  if (n) return s.replace(/\{name\}/g, n);
  const out = s
    .replace(/^\{name\}(?:\s+(?:garu|ji|sir|గారు|जी|சார்))?[,.]?\s*/u, '')
    .replace(/,?\s*\{name\}(?:\s+(?:garu|ji|sir|గారు|जी|சார்))?/gu, '');
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** Look up a nurse line. lang: 'te'|'hi'|'en'|...; script: 'latin'|'native'. */
export function nurseLine(key, { lang = 'en', script = 'latin', vars = {} } = {}) {
  const entry = NURSE_LINES[key];
  if (!entry) return key;
  let v = entry[lang] ?? entry.en;
  if (v && typeof v === 'object') v = v[script] ?? v.latin ?? v.native;
  if (typeof v !== 'string') v = typeof entry.en === 'string' ? entry.en : key;
  if ('name' in vars) v = fillName(v, vars.name);
  return v.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
}
