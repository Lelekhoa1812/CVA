export type Project = { name: string; summary?: string; description?: string };
export type Experience = { companyName: string; role: string; summary?: string; description?: string };
export type Profile = {
  name: string;
  major: string;
  school: string;
  studyPeriod?: string;
  email: string;
  workEmail?: string;
  phone: string;
  website?: string;
  linkedin?: string;
  skills?: string;
  projects: Project[];
  experiences: Experience[];
  languages?: string;
};

export type StyleId = "style1" | "style2" | "style3" | "style4" | "style5";
export type TextSize = "auto" | "large" | "small";
export type AccentColor = "black" | "dark-blue" | "dark-gray" | "crimson" | "dark-green";
export type Look = { textSize: TextSize; accentColor: AccentColor };

export type StyleOption = { id: StyleId; label: string; summary: string; image: string };
