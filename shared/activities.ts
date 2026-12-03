export const SWAG_ITEMS = [
  { id: "mug", name: "Yeti mug", icon: "☕", description: "An insulated mug for coffee breaks." },
  { id: "shirt", name: "This Dot T-shirt", icon: "👕", description: "A team tee for Pizza Friday or a meetup." },
  { id: "stickers", name: "Sticker pack", icon: "✦", description: "A few This Dot stickers for laptops and water bottles." },
] as const;
export type SwagItemId = (typeof SWAG_ITEMS)[number]["id"];

export const BOARD_NOTE_LIMIT = 96;
export const BOARD_CAPACITY = 6;
