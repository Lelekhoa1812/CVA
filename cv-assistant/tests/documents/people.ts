// Synthetic people only. Nothing here belongs to a real person.
export const PRIYA = {
  name: "Priya Raman", major: "Bachelor of Software Engineering (Honours)", school: "University of Technology Sydney", studyPeriod: "2014 – 2018",
  email: "priya.raman@example.com", workEmail: "", phone: "0400 111 222", website: "https://priyaraman.example.com/", linkedin: "https://www.linkedin.com/in/priya-raman-example",
  profileSummary: "Software engineer with experience in payments and logistics platforms. I build reliable back-end services, improve slow systems and help newer engineers settle in.",
  skills: "TypeScript, Node.js, Python, PostgreSQL, Redis, Kafka, AWS, Docker, Terraform, GraphQL, React, Datadog, CI/CD, System design",
  languages: "English (fluent), Tamil (native)",
  experiences: [
    { companyName: "Harbourline Payments", role: "Senior Software Engineer", location: "Sydney", timeFrom: "Mar 2022", timeTo: "Present", description: "- Led the rebuild of the settlement service in TypeScript and PostgreSQL, cutting the nightly run from 95 minutes to 12 minutes.\n- Introduced contract tests across 9 services, which reduced failed releases by 40%.\n- Mentor three junior engineers and run the fortnightly incident review.\n- Moved card tokenisation off an end-of-life vendor with no customer downtime." },
    { companyName: "Freightwise", role: "Software Engineer", location: "Melbourne", timeFrom: "Jan 2019", timeTo: "Feb 2022", description: "- Built the driver tracking API in Node.js and Kafka, handling 2 million location updates a day.\n- Reduced AWS spend by A$14,000 a month by resizing services and removing unused storage.\n- Worked with dispatch staff on site to redesign the booking screen, which halved data entry errors." },
    { companyName: "Kestrel Labs", role: "Graduate Developer", location: "Sydney", timeFrom: "Feb 2018", timeTo: "Dec 2018", description: "- Wrote Python data imports for a hospital rostering product.\n- Fixed accessibility issues found in an external audit." },
  ],
  projects: [
    { name: "Tidewatch", description: "An open source tide and swell alert service used by a local surf club. Built with TypeScript, Redis and a small React front end." },
    { name: "Ledger Diff", description: "A command line tool that compares two bank exports and explains the differences. Written in Python and published with full documentation." },
  ],
};

export const MARCUS = {
  name: "Marcus Oyelaran-Whitfield", major: "Diploma of Nursing", school: "Holmesglen Institute", studyPeriod: "2011 – 2013", email: "marcus.oyelaran.whitfield@example.org", phone: "+61 400 333 444", website: "", linkedin: "",
  profileSummary: "Registered nurse working in aged care and rehabilitation.", skills: "Wound care, Medication management, Care planning, Manual handling, Family communication, Palliative care", languages: "English, Yoruba",
  experiences: [
    { companyName: "Banksia Grove Residential Care", role: "Registered Nurse", location: "Geelong", timeFrom: "2017", timeTo: "Present", description: "Lead the afternoon shift for a 60 bed home. Write and review care plans with residents and families. Train new staff in safe manual handling." },
    { companyName: "Westbrook Rehabilitation Hospital", role: "Enrolled Nurse", location: "Melbourne", timeFrom: "2013", timeTo: "2017", description: "Cared for patients recovering from hip and knee surgery. Kept medication records and raised concerns early." },
  ],
  projects: [],
};

export const LINH = {
  name: "Nguyễn Thị Mỹ Linh", major: "Bachelor of Accounting", school: "Đại học Kinh tế Quốc dân", studyPeriod: "2012 – 2016", email: "linh.nguyen@example.com", phone: "0400 555 666", website: "", linkedin: "linkedin.com/in/linh-example",
  profileSummary: "Accountant with month-end, payroll and BAS experience in family businesses.", skills: "Xero, MYOB, BAS, Payroll, Excel, Bank reconciliation", languages: "Tiếng Việt, English",
  experiences: [{ companyName: "Công ty Hoa Sen", role: "Kế toán tổng hợp", location: "Hà Nội", timeFrom: "07/2016", timeTo: "03/2021", description: "- Quản lý sổ cái và báo cáo tháng.\n- Prepared payroll for 45 staff.\n- Reconciled supplier accounts each week." }],
  projects: [],
};

/** A long history that cannot fit one page without cuts. */
export const LONG = {
  ...PRIYA, name: "Samuel Achterberg",
  experiences: Array.from({ length: 7 }, (_, i) => ({ companyName: `Example Company ${"ABCDEFG"[i]}`, role: i % 2 ? "Project Coordinator" : "Project Manager", location: "Brisbane", timeFrom: `${2010 + i * 2}`, timeTo: `${2012 + i * 2}`, description: Array.from({ length: 6 }, (_, j) => `- Delivered work package ${i + 1}${j + 1} with suppliers and site staff, keeping a clear record of decisions, costs and risks for the steering group.`).join("\n") })),
};
