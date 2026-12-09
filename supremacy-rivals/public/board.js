// The Supremacy Rivals board: a city of six districts around a 32-space
// square, four Metro lines, two utilities, two card decks and four corners.
// Everything here is plain data shared by the engine, the bots and the UI.

export const BOARD_SIZE = 32;
export const PAYDAY = 200; // collected each time you pass or land on Payday
export const CELL = 8; // the Holding Cell corner
export const BAIL = 50;
export const TAX = 150;
export const METRO_PRICE = 200;
export const UTILITY_PRICE = 150;

export const DISTRICTS = {
  harbor: { name: "Harbor", color: "#1aa6a6", house: 50 },
  oldtown: { name: "Old Town", color: "#d98b2b", house: 50 },
  arts: { name: "Arts District", color: "#a24bd1", house: 100 },
  campus: { name: "Campus", color: "#3aa34a", house: 100 },
  finance: { name: "Financial", color: "#2a5bd7", house: 150 },
  skyline: { name: "Skyline", color: "#d7333f", house: 200 },
};

// Rent on a bare lot, then with 1–4 houses and with a tower (5).
function rents(price) {
  const base = Math.max(2, Math.round(price * 0.07));
  const r5 = (x) => (x < 20 ? x : Math.round(x / 5) * 5);
  return [base, ...[5, 15, 40, 55, 70].map((m) => r5(base * m))];
}

const lot = (name, district, price) => ({ kind: "lot", name, district, price, rent: rents(price) });
const metro = (name) => ({ kind: "metro", name, price: METRO_PRICE });
const utility = (name, icon) => ({ kind: "utility", name, icon, price: UTILITY_PRICE });

export const SPACES = [
  { kind: "payday", name: "Payday" },
  lot("Dock Street", "harbor", 60),
  { kind: "news", name: "City News" },
  lot("Pier Lane", "harbor", 60),
  lot("Cannery Row", "harbor", 80),
  metro("North Line"),
  lot("Brick Avenue", "oldtown", 100),
  lot("Clock Square", "oldtown", 100),
  { kind: "cell", name: "Holding Cell" },
  lot("Market Street", "oldtown", 120),
  utility("Power Co.", "bolt"),
  lot("Gallery Walk", "arts", 140),
  lot("Studio Lane", "arts", 140),
  metro("East Line"),
  lot("Mural Boulevard", "arts", 160),
  { kind: "lucky", name: "Lucky Break" },
  { kind: "park", name: "City Park" },
  lot("Campus Drive", "campus", 180),
  { kind: "news", name: "City News" },
  lot("Library Way", "campus", 180),
  lot("Quad Plaza", "campus", 200),
  metro("South Line"),
  lot("Exchange Street", "finance", 220),
  lot("Vault Avenue", "finance", 220),
  { kind: "busted", name: "Busted!" },
  lot("Tower Plaza", "finance", 240),
  utility("Fiber Net", "wifi"),
  lot("Rooftop Road", "skyline", 280),
  metro("West Line"),
  lot("Penthouse Place", "skyline", 300),
  { kind: "tax", name: "City Tax", amount: TAX },
  lot("Summit Heights", "skyline", 350),
];

export const isProperty = (i) => ["lot", "metro", "utility"].includes(SPACES[i]?.kind);
export const PROPERTIES = SPACES.map((_, i) => i).filter(isProperty);
export const districtLots = (d) => PROPERTIES.filter((i) => SPACES[i].district === d);
export const METROS = PROPERTIES.filter((i) => SPACES[i].kind === "metro");
export const UTILITIES = PROPERTIES.filter((i) => SPACES[i].kind === "utility");

// Card effects: {cash}, {to}, {back}, {nearest: "metro"}, {cell}, {free},
// {repairs: [perHouse, perTower]}.
export const DECKS = {
  news: [
    { text: "Street festival! Your food stand takes $100.", cash: 100 },
    { text: "Parking ticket. Pay $40.", cash: -40 },
    { text: "Catch the express to Payday. Collect $200.", to: 0 },
    { text: "Ride to the nearest Metro line.", nearest: "metro" },
    { text: "Caught jaywalking downtown. Go to the Holding Cell.", cell: true },
    { text: "Tax refund. Collect $60.", cash: 60 },
    { text: "Your buildings need repairs: $25 per house, $100 per tower.", repairs: [25, 100] },
    { text: "Wrong turn. Go back 3 spaces.", back: 3 },
    { text: "Friends in high places. Keep this card to leave the Holding Cell free.", free: true },
    { text: "Meet a friend at Quad Plaza.", to: 20 },
    { text: "Cracked your phone screen. Pay $50.", cash: -50 },
    { text: "Found $20 in an old coat. Keep it.", cash: 20 },
  ],
  lucky: [
    { text: "Your startup is bought out! Collect $150.", cash: 150 },
    { text: "Take the view from Summit Heights.", to: 31 },
    { text: "Advance to Payday. Collect $200.", to: 0 },
    { text: "Speeding on the ring road. Pay $15.", cash: -15 },
    { text: "Wrong place, wrong time. Go to the Holding Cell.", cell: true },
    { text: "A lawyer owes you a favor. Keep this card to leave the Holding Cell free.", free: true },
    { text: "City inspection: $40 per house, $115 per tower.", repairs: [40, 115] },
    { text: "Shares pay a dividend. Collect $50.", cash: 50 },
    { text: "Hop on the North Line.", to: 5 },
    { text: "Gym membership renews. Pay $30.", cash: -30 },
    { text: "You win the city photo contest. Collect $100.", cash: 100 },
    { text: "Opening night at Gallery Walk.", to: 11 },
  ],
};

export const TOKENS = [
  { id: "taxi", label: "Taxi" },
  { id: "scooter", label: "Scooter" },
  { id: "bike", label: "Bike" },
  { id: "bus", label: "Bus" },
  { id: "skate", label: "Skateboard" },
  { id: "copter", label: "Helicopter" },
];
export const PLAYER_COLORS = ["#e8453c", "#2f8cf0", "#28b463", "#f2b705", "#9b59d0", "#ef7d22"];
