import type { ContentDoc, FactSnapshot } from "../../src/lib/documents/types";
import { verbatimContent } from "../../src/lib/documents/facts";

export function sampleLetter(facts: FactSnapshot): ContentDoc {
  const p = (id: string, text: string, sourceIds: string[]) => ({ id, text, sourceIds, origin: "rewritten" as const });
  return {
    ...verbatimContent("letter", facts),
    letter: {
      date: "22 December 2026", recipient: ["Hiring team", "Southern Rail Freight"], greeting: "Dear hiring team,", closing: "Kind regards,",
      paragraphs: [
        p("l1", "I am applying for the Platform Engineer role. Your advertisement describes services that dispatchers rely on through the night, which is close to the work I have done in payments and freight.", ["e1", "e2"]),
        p("l2", "At Harbourline Payments I led the rebuild of the settlement service in TypeScript and PostgreSQL, cutting the nightly run from 95 minutes to 12 minutes. I also introduced contract tests across 9 services, which reduced failed releases by 40%.", ["e1"]),
        p("l3", "Before that, at Freightwise, I built the driver tracking API in Node.js and Kafka and worked with dispatch staff on site to redesign the booking screen. Sitting beside the people who use a system has shaped how I plan and test my work.", ["e2"]),
        p("l4", "I would welcome the chance to talk about how you run your platform today and where it needs to go next. Thank you for reading my application.", ["e1"]),
      ],
    },
  };
}
