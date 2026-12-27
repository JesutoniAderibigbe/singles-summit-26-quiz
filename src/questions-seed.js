export const EVENT_INFO = {
  church: 'LIFEWAY BAPTIST CHURCH',
  churchLocation: 'OPELOPE OLORUN ESTATE ELEWURO, IB.',
  churchFullAddress: 'Lifeway Baptist Church, Opelope Olorun Estate, Elewuro, Ibadan.',
  badge: 'SSH 2026',
  titleMain: "Single's Summit",
  titleYear: '26',
  subtitle: 'Homecoming 4.0',
  speakerName: 'Jesutoni ADERIBIGBE',
  speakerRole: 'SOFTWARE ENGINEER',
  topic: 'Positioning For the Future: Leveraging Artificial Intelligence and Digital Skills for Career Opportunities.',
  time: '11:00AM Prompt',
  date: 'Monday, 28th December 2026'
};

export const AVATARS = [
  '🚀', '💡', '🔥', '👑', '⚡', '🎯',
  '🧠', '✨', '🌟', '💻', '🦁', '🎓',
  '🌍', '💎', '🙌', '🎨'
];

export const OPTION_SHAPES = [
  { key: 'A', symbol: '▲', label: 'Crimson', colorClass: 'tile-a' },
  { key: 'B', symbol: '◆', label: 'Cobalt', colorClass: 'tile-b' },
  { key: 'C', symbol: '●', label: 'Gold', colorClass: 'tile-c' },
  { key: 'D', symbol: '■', label: 'Emerald', colorClass: 'tile-d' }
];

export const DEFAULT_QUESTION_SET = {
  title: 'Positioning For the Future — AI & Digital Skills Icebreaker',
  subtitle: EVENT_INFO.topic,
  speaker: 'Jesutoni Aderibigbe',
  questions: [
    {
      cat: 'Room Poll',
      prompt: 'Be honest — what\'s your relationship status stepping into 2027?',
      emoji: '💍 👀 ✨',
      options: [
        'Single & thriving in purpose',
        'Waiting on the Lord (mostly patiently 🙏)',
        'Dating / Talking stage ("Just friends" 👀)',
        'Single & focused on my career bag 💼'
      ],
      answer: 0,
      time: 15,
      fact: 'Single, waiting, or dating — building strong skills & purpose makes you ready for BOTH destiny and opportunity! (+500 pts for every honest vote!)'
    },
    {
      cat: 'Room Poll',
      prompt: 'What best describes your career or hustle vibe right now?',
      emoji: '💼 🚀 🔥',
      options: [
        'Student / NYSC — plotting my global breakout 🎓',
        '9-to-5 Builder — ready to 10x my income 💼',
        'Founder / Freelancer — CEO of myself 🚀',
        'Career Pivot — figuring it out & hungry to grow 🌱'
      ],
      answer: 0,
      time: 15,
      fact: 'Students, 9-to-5ers, founders, and pivoters all need the SAME 2027 cheat code: AI & digital leverage! (+500 pts for everyone!)'
    },
    {
      cat: 'AI Tool Check',
      prompt: 'Which of these is NOT a real AI tool for building apps & careers?',
      emoji: '🤖 🍲 ⚡',
      options: [
        'Cursor',
        'Lovable',
        'Amala',
        'ChatGPT'
      ],
      answer: 2,
      time: 15,
      fact: 'Cursor, Lovable, and ChatGPT are real AI tools helping people build apps & websites in minutes. Amala just fuels the Ibadan brain!'
    },
    {
      cat: 'Emoji Puzzle',
      prompt: 'Decode this fast-rising AI superpower!',
      emoji: '🧠 💬 ⚡',
      options: [
        'Prompt Engineering',
        'Bluetooth Pairing',
        'Cloud Storage',
        'Wi-Fi Tethering'
      ],
      answer: 0,
      time: 15,
      fact: 'Great answers start with great questions! Guiding AI clearly is one of the fastest-growing career skills today.'
    },
    {
      cat: 'Future Myth-Buster',
      prompt: 'Finish the golden career rule of the AI era: "AI won\'t replace you — ___"',
      emoji: '🚀',
      options: [
        'Your alarm clock will',
        'A person using AI will',
        'NEPA will',
        'Robots from 2050 will'
      ],
      answer: 1,
      time: 15,
      fact: 'AI is a multiplier, not a replacement. Pairing human creativity & faith-driven purpose with AI puts you miles ahead!'
    },
    {
      cat: 'Emoji Puzzle',
      prompt: 'Guess the global career lifestyle!',
      emoji: '🌍 💻 ☕ 💵',
      options: [
        'Cyber Café Manager',
        'Laptop Repair Shop',
        'Remote Global Tech Work',
        'Online Shopping'
      ],
      answer: 2,
      time: 15,
      fact: 'You can live right here in Ibadan and build products, design brands, or solve problems for teams anywhere on earth.'
    },
    {
      cat: 'AI & Careers',
      prompt: 'Which field does NOT require writing code to leverage AI & digital skills?',
      emoji: '✨',
      options: [
        'Medicine & Healthcare',
        'Fashion, Media & Marketing',
        'Education, Finance & Ministry',
        'ALL of the above!'
      ],
      answer: 3,
      time: 15,
      fact: 'Digital skills aren\'t just for software engineers! Every profession is being upgraded by people who master smart tools.'
    },
    {
      cat: 'Naija Tech Win',
      prompt: 'Which Nigerian startup was acquired by Stripe for over $200M — proving global tech can be built from Nigeria?',
      emoji: '💸 📚',
      options: [
        'Paystack',
        'OPay',
        'Kuda',
        'PiggyVest'
      ],
      answer: 0,
      time: 15,
      fact: 'Paystack proved that excellence has no postcode. Your location is a launchpad, never a limitation!'
    },
    {
      cat: 'AI Basics',
      prompt: 'When an AI confidently invents a completely fake Bible verse or stat, tech folks call it...',
      emoji: '🤖 🎭',
      options: [
        'A Glitch in the Matrix',
        'An AI Hallucination',
        'Deepfake Drama',
        'Algorithm Vibes'
      ],
      answer: 1,
      time: 15,
      fact: 'AI is a brilliant assistant, NOT the final authority! Your human judgment, discernment, and verification stay irreplaceable.'
    },
    {
      cat: 'Emoji Puzzle',
      prompt: 'Guess the career-boosting platform!',
      emoji: '💼 🔗 🤝',
      options: [
        'TikTok',
        'WhatsApp Status',
        'LinkedIn',
        'Spotify'
      ],
      answer: 2,
      time: 15,
      fact: 'Show your work! Sharing what you learn and build online turns silent effort into global opportunities.'
    },
    {
      cat: 'Digital Skills',
      prompt: 'What is the #1 fastest way to prove a digital skill to an employer or client in 2027?',
      emoji: '🏆',
      options: [
        'Bolding "Hardworking & Fast Learner" on your CV',
        'Messaging their DM with "Pls sir"',
        'Stacking 12 certificates you never practiced',
        'Showing a real portfolio of projects you built'
      ],
      answer: 3,
      time: 15,
      fact: 'Proof beats promises! Even 2–3 real mini-projects answer more doubts than a five-page CV.'
    },
    {
      cat: 'AI Superpowers',
      prompt: 'Which Google AI tool turns lecture notes, PDFs, or sermons into a study guide & audio podcast?',
      emoji: '📓 🎧',
      options: [
        'NotebookLM',
        'Google Maps',
        'Google Calendar',
        'YouTube Shorts'
      ],
      answer: 0,
      time: 15,
      fact: 'Learning fast is the ultimate cheat code. With tools like NotebookLM & Gemini, you can master new skills in half the time!'
    },
    {
      cat: 'Just for Fun',
      prompt: 'Your boss asks for a 10-slide pitch deck in 15 minutes. What does a 2027-ready pro do?',
      emoji: '😅 ⚡',
      options: [
        'Fake a sudden network outage and go offline',
        'Draft the outline with AI, refine with insight & deliver early!',
        'Cry silently in the restroom',
        'Send one blank slide titled "Coming Soon"'
      ],
      answer: 1,
      time: 15,
      fact: 'AI handles the first 70% rough draft so you can pour your energy into the final 30% of strategy, excellence, and polish.'
    },
    {
      cat: 'Emoji Puzzle',
      prompt: 'Decode the winning formula for positioning yourself in 2027!',
      emoji: '🙏 💡 🤖 📈',
      options: [
        'Pray, Sleep, Repeat, Profit',
        'Wi-Fi, Data, Charger, Powerbank',
        'Purpose + Creativity + AI = Exponential Growth',
        'Crypto, Forex, Vibes, Cruise'
      ],
      answer: 2,
      time: 15,
      fact: 'Daniel carried both spiritual excellence and ten times better skill (Daniel 1:20). Faith + digital competence is unstoppable!'
    },
    {
      cat: 'Session Launchpad',
      prompt: 'When is the BEST time to start positioning yourself with AI & digital skills for the future?',
      emoji: '🔥 🎯',
      options: [
        'After I buy a ₦3 million MacBook',
        'Next year when I feel 100% ready',
        'Only if I study Computer Science',
        'Right here, right now — starting with today\'s session!'
      ],
      answer: 3,
      time: 15,
      fact: 'You don\'t need everything to start — just start with what\'s in your hands. Let\'s welcome Jesutoni Aderibigbe!'
    }
  ]
};
