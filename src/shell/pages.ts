export const PAGES = [
  { id: "c10-light", label: "10 · Light", src: "/ncert/c10-light.png" },
  { id: "c10-electricity", label: "10 · Electricity", src: "/ncert/c10-electricity.png" },
  { id: "c10-reactions", label: "10 · Reactions", src: "/ncert/c10-reactions.png" },
  { id: "c12-coulomb", label: "12 · Charges", src: "/ncert/c12-coulomb.png" },
  { id: "c12-raoult", label: "12 · Solutions", src: "/ncert/c12-raoult.png" },
] as const;

export type PageId = (typeof PAGES)[number]["id"];
