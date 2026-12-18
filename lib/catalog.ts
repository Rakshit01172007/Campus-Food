export type Point = { lat: number; lng: number };
export type Address = Point & { label: string; source: "demo" | "gps" | "pin" | "google"; accuracy?: number };
export type Mode = "Delivery" | "Pickup" | "Dine-in";
export type Slot = "Breakfast" | "Lunch" | "Dinner";
export type MealCategory = Slot | "Snacks";
export type Dish = { id: string; name: string; group: string; price: number; veg: boolean; slots: Slot[]; image?: string; ingredients?: string; protein?: number; calories?: number; stock: number;
  mealCategory?: MealCategory; discountedPrice?: number; photo?: string; available?: boolean; archived?: boolean };
export const dishPrice = (dish: Dish) => dish.discountedPrice ?? dish.price;
export const canOrderDish = (dish: Dish) => !dish.archived && dish.available !== false && dish.stock > 0;

export function menuImageURL(path?: string) {
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return origin && path && /^[a-z0-9-]+\/[a-f0-9-]{36}\.webp$/.test(path)
    ? origin.replace(/\/$/, "") + "/storage/v1/object/public/campus-food-menu/" + path : undefined;
}
export type Plan = { id: string; name: string; price: number; slots: Slot[]; days: number; fee: number };
export type Outlet = Point & { id: string; name: string; type: "Mess" | "FitMeals" | "Cafe"; area: string; cuisine: string; rating: number; minutes: number; image: string; hours: string; capacity: number; active: boolean; modes: Mode[]; menu: Dish[]; plans: Plan[] };

export const CAMPUS = {
  id: "graphic-era-dehradun",
  name: "Graphic Era (Deemed to be University)",
  short: "Graphic Era",
  area: "Clement Town, Dehradun",
  address: "566/6, Bell Road, Society Area, Clement Town, Dehradun, Uttarakhand 248002, India",
  lat: 30.2679993,
  lng: 77.9960119,
};

export const DEMO_ADDRESS: Address = { lat: CAMPUS.lat, lng: CAMPUS.lng, label: "Graphic Era Main Gate · demo", source: "demo" };
export const HOSTEL_ADDRESS: Address = { lat: 30.2672, lng: 77.997, label: "Campus hostel pickup point · demo", source: "demo" };
export const RADIUS = Number(process.env.NEXT_PUBLIC_PILOT_RADIUS_KM) || 3;
export const OFFER = "CAMPUS30";
export type DeliveryEstimate = { distanceKm: number; fee: number; basis: "road" | "straight-line" };
export function deliveryEstimate(kilometers: number, basis: DeliveryEstimate["basis"]): DeliveryEstimate {
  const meters = Math.max(0, Math.round(kilometers * 1000));
  return { distanceKm: meters / 1000, fee: 15 + 5 * Math.max(0, Math.ceil(meters / 1000) - 1), basis };
}
export const localDeliveryEstimate = (outlet: Point, address: Point) => deliveryEstimate(distance(outlet, address), "straight-line");
export const money = (value: number) => "₹" + value.toLocaleString("en-IN");
export const today = (offset = 0, now = Date.now()) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date(now + offset * 86_400_000));
export const dateLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short",
}).format(new Date(iso.length === 10 ? iso + "T12:00:00+05:30" : iso));

export function distance(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(h, 1)));
}

export function canDeliver(outlet: Outlet, address: Address | null) {
  return !!address && outlet.modes.includes("Delivery") && distance(outlet, address) <= RADIUS;
}

const mealSlots = (group: string): Slot[] => {
  if (/breakfast/i.test(group)) return ["Breakfast"];
  if (["Thalis & rice", "Curries & sabzi", "Extras"].includes(group)) return ["Lunch", "Dinner"];
  if (/^lunch/i.test(group)) return ["Lunch"];
  if (/^dinner/i.test(group)) return ["Dinner"];
  return ["Breakfast", "Lunch", "Dinner"];
};
const dish = (id: string, name: string, group: string, price: number, image?: string, availableSlots = mealSlots(group)): Dish =>
  ({ id, name, group, price, image: image ?? id, veg: true, slots: availableSlots, stock: 80 });
const fit = (id: string, name: string, price: number, protein: number, calories: number, ingredients: string, image?: string, veg = true, availableSlots: Slot[] = ["Lunch", "Dinner"]): Dish =>
  ({ ...dish(id, name, "Protein meals", price, image, availableSlots), protein, calories, ingredients, veg });
const plan = (id: string, name: string, price: number, slots: Slot[], days = 26): Plan =>
  ({ id, name, price, slots, days, fee: 20 });
const createOutlet = (data: Omit<Outlet, "capacity" | "active" | "modes">): Outlet =>
  ({ ...data, capacity: 80, active: true, modes: ["Delivery", "Pickup", "Dine-in"] });

export const CATALOG = [
  createOutlet({ id: "ghar-ka-swaad", name: "Ghar Ka Swaad", type: "Mess", lat: 30.2700, lng: 77.9953, area: "Bell Road", cuisine: "North Indian · Homestyle", rating: 4.6, minutes: 24, image: "thali", hours: "7:30 am – 9:30 pm", plans: [
    plan("lunch", "Lunch Only", 1800, ["Lunch"]), plan("dinner", "Dinner Only", 1800, ["Dinner"]),
    plan("lunch-dinner", "Lunch + Dinner", 3200, ["Lunch", "Dinner"]),
    plan("full-day", "Breakfast + Lunch + Dinner", 4200, ["Breakfast", "Lunch", "Dinner"]),
  ], menu: [
    dish("thali", "Regular Indian Thali", "Thalis & rice", 99, "thali"),
    dish("rajma", "Rajma Chawal", "Thalis & rice", 75, "rajma"),
    dish("chole", "Chole Chawal", "Thalis & rice", 75), dish("kadhi", "Kadhi Chawal", "Thalis & rice", 69),
    dish("dal-tadka", "Dal Tadka", "Curries & sabzi", 59, "dal"),
    dish("arhar", "Arhar / Toor Dal", "Curries & sabzi", 55), dish("chana-dal", "Chana Dal", "Curries & sabzi", 55),
    dish("aloo-gobi", "Aloo Gobi", "Curries & sabzi", 59, "gobi"), dish("aloo-matar", "Aloo Matar", "Curries & sabzi", 59),
    dish("mix-veg", "Mix Veg", "Curries & sabzi", 65), dish("seasonal", "Seasonal Sabzi", "Curries & sabzi", 55),
    dish("paneer", "Paneer Masala", "Curries & sabzi", 95), dish("kadhi-pakora", "Kadhi Pakora", "Curries & sabzi", 59),
    dish("soya-masala", "Soya Masala", "Curries & sabzi", 69),
    dish("paratha", "Aloo Paratha", "Breakfast", 45, "paratha"), dish("poha", "Poha", "Breakfast", 35, "poha"),
    dish("upma", "Vegetable Upma", "Breakfast", 39), dish("idli", "Idli & Coconut Chutney", "Breakfast", 45),
    dish("ajwain-chilla", "Ajwain Besan Chilla", "Breakfast", 49), dish("vada", "Medu Vada & Sambar", "Breakfast", 49),
    dish("daliya", "Vegetable Daliya", "Breakfast", 39),
    dish("roti", "Roti", "Extras", 12), dish("rice", "Steamed Rice", "Extras", 39),
  ] }),
  createOutlet({ id: "fitclub-kitchen", name: "FitClub Kitchen", type: "FitMeals", lat: 30.2646, lng: 77.9978, area: "Society Area", cuisine: "Protein bowls · Indian", rating: 4.7, minutes: 29, image: "paneer-bowl", hours: "8 am – 9 pm", plans: [
    plan("fit-basic", "Fit Basic", 6000, ["Lunch", "Dinner"], 24),
    plan("fit-plus", "Fit Plus", 7000, ["Breakfast", "Lunch", "Dinner"]),
  ], menu: [
    fit("soya-bowl", "Soya Rice Bowl", 119, 25, 465, "Soya chunks, rice, seasonal vegetables", undefined, true, ["Lunch"]),
    fit("bhurji", "Paneer Bhurji", 109, 20, 350, "Paneer, tomato, onion", undefined, true, ["Breakfast"]),
    fit("egg-curry", "Egg Curry", 105, 19, 370, "Eggs, tomato, onion", undefined, false, ["Dinner"]),
    fit("chana", "Chana Protein Bowl", 109, 17, 415, "Chana, rice, curd, vegetables", undefined, true, ["Lunch"]),
    fit("chicken", "Chicken Rice Bowl", 159, 36, 525, "Chicken, rice, seasonal vegetables", "chicken", false, ["Lunch"]),
    fit("paneer-bowl", "Paneer Rice Bowl", 139, 23, 495, "Paneer, rice, seasonal vegetables", "paneer-bowl", true, ["Dinner"]),
    fit("pulao", "Soya Pulao", 125, 24, 465, "Soya, rice, peas", undefined, true, ["Dinner"]),
    fit("protein-thali", "High-Protein Indian Thali", 149, 30, 580, "Dal, chana, paneer, roti, curd", undefined, true, ["Lunch"]),
    { ...fit("oats", "Curd & Oats", 79, 13, 315, "Oats, curd, fruit", undefined, true, ["Breakfast"]), group: "Breakfast" },
    { ...fit("besan-chilla", "Besan Chilla & Curd", 89, 20, 345, "Besan chilla, curd, coriander", "besan-chilla", true, ["Breakfast"]), group: "Breakfast" },
    { ...fit("egg-wrap", "Egg & Paneer Breakfast Wrap", 99, 24, 390, "Egg, paneer, whole wheat wrap", "egg-wrap", false, ["Breakfast"]), group: "Breakfast" },
    { ...fit("sprouts-chaat", "Sprouts Paneer Chaat", 85, 18, 310, "Moong sprouts, paneer, tomato, lemon", "sprouts-paneer", true, ["Breakfast"]), group: "Breakfast" },
    { ...fit("moong-dosa", "Paneer Moong Dosa", 109, 22, 360, "Moong dal, paneer, coriander", "moong-dosa", true, ["Breakfast"]), group: "Breakfast" },
    { ...fit("banana-oats", "Banana Peanut Oats", 89, 16, 375, "Oats, banana, peanuts, curd", "banana-oats", true, ["Breakfast"]), group: "Breakfast" },
    fit("chicken-pepper", "Chicken Pepper Bowl", 149, 34, 440, "Chicken, vegetables, pepper", "chicken-pepper", false, ["Dinner"]),
    fit("paneer-khichdi", "Paneer Moong Khichdi", 119, 22, 410, "Moong dal, rice, paneer, vegetables", "paneer-khichdi", true, ["Dinner"]),
    fit("rajma-quinoa", "Rajma Quinoa Bowl", 129, 20, 455, "Rajma, quinoa, carrot, cucumber", "rajma-quinoa", true, ["Lunch"]),
    fit("fit-dal-rice", "Double Dal Rice Bowl", 105, 20, 450, "Dal, steamed rice, spices", "dal-rice", true, ["Lunch"]),
    fit("fit-chole", "Chole Masala", 109, 19, 390, "Chickpeas, tomato, onion, masala", "chole", true, ["Lunch"]),
    fit("tikka-roti", "Chicken Tikka & Rotis", 159, 35, 475, "Chicken tikka, whole wheat rotis, green chutney", "tikka-roti", false, ["Dinner"]),
    fit("fit-soya-masala", "Soya Masala", 109, 26, 385, "Soya chunks, tomato, ginger, spices", "soya-masala", true, ["Dinner"]),
  ] }),
  createOutlet({ id: "campus-brew-cafe", name: "Campus Brew Cafe", type: "Cafe", lat: 30.2694, lng: 77.9994, area: "Clement Town", cuisine: "Cafe · Sandwiches · Beverages", rating: 4.5, minutes: 22, image: "brew", hours: "7:30 am – 9 pm", plans: [], menu: [
    dish("sandwich", "Veg Sandwich", "Lunch & dinner", 59, "veg-sandwich", ["Lunch", "Dinner"]),
    dish("grilled", "Grilled Sandwich", "Lunch & dinner", 79, "sandwich", ["Lunch", "Dinner"]), dish("burger", "Veg Burger", "Lunch & dinner", 85, "burger", ["Lunch", "Dinner"]),
    dish("fries", "French Fries", "Sides", 65, undefined, ["Lunch", "Dinner"]), dish("momos", "Steamed Momos", "Lunch & dinner", 69, "momos", ["Lunch", "Dinner"]),
    dish("pasta", "Pasta", "Lunch & dinner", 99, undefined, ["Lunch", "Dinner"]), dish("maggi", "Masala Maggi", "All-day bites", 55, "maggi"),
    dish("coffee", "Cold Coffee", "Drinks", 79, "coffee"), dish("chai", "Chai", "Drinks", 20),
    dish("brew-poha", "Masala Poha", "Breakfast", 39, "poha", ["Breakfast"]), dish("brew-paratha", "Aloo Paratha & Curd", "Breakfast", 59, "paratha", ["Breakfast"]),
    { ...dish("brew-eggs", "Masala Omelette Toast", "Breakfast", 69, "omelette-toast"), veg: false }, dish("brew-oats", "Fruit Curd Oats", "Breakfast", 55, "oats", ["Breakfast"]),
    dish("brew-rice", "Rajma Rice Bowl", "Lunch & dinner", 89, "rajma", ["Lunch", "Dinner"]),
  ] }),
  createOutlet({ id: "the-hungry-corner", name: "The Hungry Corner", type: "Cafe", lat: 30.2736, lng: 77.998, area: "Turner Road side", cuisine: "Street food · Rolls · Indo-Chinese", rating: 4.4, minutes: 28, image: "momos", hours: "7:30 am – 10 pm", plans: [], menu: [
    dish("veg-roll", "Veg Roll", "Lunch & dinner", 55, undefined, ["Lunch", "Dinner"]), dish("paneer-roll", "Paneer Roll", "Lunch & dinner", 75, "roll", ["Lunch", "Dinner"]),
    dish("noodles", "Hakka Noodles", "Lunch & dinner", 79, "noodles", ["Lunch", "Dinner"]), dish("fried-rice", "Fried Rice", "Lunch & dinner", 79, undefined, ["Lunch", "Dinner"]),
    dish("chilli-potato", "Chilli Potato", "Sides", 75, undefined, ["Lunch", "Dinner"]), dish("pizza", "Personal Pizza", "Lunch & dinner", 109, "pizza", ["Lunch", "Dinner"]),
    dish("momos", "Steamed Momos", "Lunch & dinner", 65, "momos", ["Lunch", "Dinner"]), dish("sandwich", "Veg Sandwich", "Lunch & dinner", 55, "veg-sandwich", ["Lunch", "Dinner"]),
    dish("corner-poha", "Lemon Poha", "Breakfast", 35, "poha", ["Breakfast"]), dish("corner-paratha", "Aloo Paratha", "Breakfast", 49, "paratha", ["Breakfast"]),
    { ...dish("corner-eggs", "Egg Bhurji Toast", "Breakfast", 65, "bhurji-toast"), veg: false }, dish("corner-chai", "Adrak Chai & Bun", "Breakfast", 30, "chai-bun"),
    dish("corner-thali", "Rajma Chawal", "Lunch & dinner", 79, "rajma", ["Lunch", "Dinner"]),
  ] }),
  createOutlet({ id: "campus-culinary-cafe", name: "Campus Culinary Cafe", type: "Cafe", lat: 30.2684, lng: 77.9967, area: "Proposed on-campus cafe", cuisine: "Cafe · Budget plates · Chai", rating: 4.5, minutes: 20, image: "maggi", hours: "8 am – 7 pm", plans: [], menu: [
    dish("maggi", "Masala Maggi", "All-day bites", 39, "maggi"), dish("sandwich", "Veg Sandwich", "Lunch & dinner", 49, "veg-sandwich", ["Lunch", "Dinner"]),
    dish("poha", "Poha", "Breakfast", 35, "poha", ["Breakfast"]), dish("paratha", "Aloo Paratha", "Breakfast", 45, "paratha", ["Breakfast"]),
    dish("coffee", "Cold Coffee", "Drinks", 59, "coffee"), dish("thali", "Veg Thali", "Lunch", 89, "thali", ["Lunch"]),
    dish("paneer-roll", "Paneer Roll", "Lunch & dinner", 69, "roll", ["Lunch", "Dinner"]), dish("chai", "Chai", "Drinks", 15),
    { ...dish("campus-eggs", "Egg Bhurji Toast", "Breakfast", 55, "bhurji-toast"), veg: false }, dish("campus-sprouts", "Sprouts Paneer Chaat", "Breakfast", 49, "sprouts-paneer"),
    dish("campus-rajma", "Rajma Chawal", "Lunch", 69, "rajma", ["Lunch"]), dish("campus-dal", "Dal Rice Bowl", "Dinner", 65, "dal-rice", ["Dinner"]),
  ] }),
];

export const ASSETS: Record<string, string> = Object.fromEntries([
  "thali", "paneer-bowl", "sandwich", "momos", "poha", "coffee", "noodles", "burger",
  "rajma", "dal", "gobi", "maggi", "paratha", "roll", "pizza", "chicken", "brew",
  "chole", "kadhi", "aloo-matar", "mix-veg", "seasonal", "paneer", "kadhi-pakora", "soya-masala", "roti", "rice",
  "soya-bowl", "bhurji", "egg-curry", "chana", "chana-dal", "pulao", "protein-thali", "oats", "fries", "pasta", "chai",
  "veg-roll", "fried-rice", "chilli-potato", "veg-sandwich", "arhar", "besan-chilla", "egg-wrap", "sprouts-paneer",
  "chicken-pepper", "paneer-khichdi", "omelette-toast", "bhurji-toast", "chai-bun", "dal-rice",
  "upma", "idli", "ajwain-chilla", "vada", "daliya", "moong-dosa", "banana-oats", "rajma-quinoa", "tikka-roti",
].map(key => [key, "/food/" + (key === "chana-dal" ? "dal" : key) + ".webp"]));

export const CATEGORIES = [
  ["All food", "thali", ""], ["Thalis", "thali", "Thali"], ["Protein bowls", "paneer-bowl", "Protein"],
  ["Sandwiches", "sandwich", "Sandwich"], ["Momos", "momos", "Momos"], ["Breakfast", "poha", "Breakfast"],
  ["Cold coffee", "coffee", "Coffee"], ["Rolls", "roll", "Roll"], ["Noodles", "noodles", "Noodles"],
  ["Pizza", "pizza", "Pizza"],
];
export const DEPARTMENTS = ["Kitchen Operations", "Food Preparation", "Customer Service", "Inventory Management", "Cafe Operations"];
export const EXPENSE_CATEGORIES = ["Raw materials", "Staff wages", "Utilities", "Packaging", "Internship stipends", "Maintenance", "Other operating costs"];
export const MEAL_TIMES = { Breakfast: "7:30–10:00 am", Lunch: "12:00–2:30 pm", Dinner: "7:00–9:30 pm" };
export const ORDER_STEPS = {
  Delivery: ["Placed", "Accepted", "Preparing", "Rider assigned", "Out for delivery", "Delivered"],
  Pickup: ["Placed", "Accepted", "Preparing", "Ready for pickup", "Collected"],
  "Dine-in": ["Placed", "Accepted", "Preparing", "Ready to serve", "Served"],
};
