/** Homework / exercise samples that open as the photo surface (solve path). */
export const QUESTIONS = [
  {
    id: "ncert-light-q10",
    label: "Q · Light Q10",
    src: "/homework/ncert-light-q12-page.png",
    /** Hint for solve when the page has many questions. */
    ask: "Solve question 10. An object 5 cm in length is held 25 cm away from a converging lens of focal length 10 cm. Draw the ray diagram and find the position, size and the nature of the image formed.",
  },
  {
    id: "ncert-light-q12",
    label: "Q · Light Q12",
    src: "/homework/ncert-light-q12-page.png",
    /** Hint for solve when the page has many questions. */
    ask: "Solve question 12. An object is placed at a distance of 10 cm from a convex mirror of focal length 15 cm. Find the position and nature of the image.",
  },
] as const;

export type QuestionId = (typeof QUESTIONS)[number]["id"];
