// Invented people for the Resume Lab render tests.
import type { ResumePdfProfile } from '../../src/lib/resume/pdf-renderer';

const job = (role: string, companyName: string, location: string, timeFrom: string, timeTo: string, description: string) => ({ role, companyName, location, timeFrom, timeTo, description });

export const nurse: ResumePdfProfile = {
  name: 'Marcus Whitfield', major: 'Diploma of Nursing', school: 'Holmesglen Institute', studyPeriod: '2011 - 2013', email: 'marcus@example.org', phone: '0400 333 444', website: 'example.org/marcus', linkedin: 'linkedin.com/in/example-marcus',
  profileSummary: 'Enrolled nurse in aged care. Trains new staff on the afternoon shift.', skills: 'Wound care, Medication management, Palliative care, Manual handling, Care planning', languages: 'English, Yoruba',
  projects: [{ name: 'Falls Prevention Roster', description: '- Set up a weekly check of walking aids.\n- Shared the roster with two other wards.' }],
  experiences: [
    job('Enrolled Nurse', 'Banksia Grove', 'Geelong', '2017', 'Present', "Nursed on the surgical ward at St. Vincent's Hospital. Reported to Dr. Helen Moss on trials."),
    job('Personal Care Assistant', 'Wattle House', 'Ballarat', '2013', '2017', '- Helped 14 residents with meals and showers.\n- Kept the night log.'),
  ],
};

const longLink = 'https://www.linkedin.com/in/wilhelmina-alexandra-constantinopoulos-featherstonehaugh-vandenberghe-montgomery-0123456789';
export const people: Record<string, ResumePdfProfile> = {
  ordinary: nurse,
  'no summary': { ...nurse, profileSummary: '' },
  bare: { name: 'Ana Bell', experiences: [{ companyName: 'Corner Bakery', description: 'Baked bread.' }], projects: [{ description: 'Ran the cake stall.' }] },
  long: {
    ...nurse, name: 'Wilhelmina Alexandra Constantinopoulos-Featherstonehaugh Vandenberghe-Montgomery',
    email: 'wilhelmina.alexandra.constantinopoulos-featherstonehaugh.vandenberghe-montgomery@mail.regional-health.example.org', website: `${longLink}/portfolio`, linkedin: longLink,
    experiences: [{ ...nurse.experiences![0], role: 'Acting Assistant Director of Community Nursing, Aged Care Quality, Clinical Governance and Regional Workforce Planning', companyName: 'Commonwealth Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts, Regional Programs and Northern Australia Division', location: 'Darwin Office, Northern Territory, Australia' }, nurse.experiences![1]],
  },
  'one job': { ...nurse, projects: [], experiences: [nurse.experiences![0]] },
  'eight jobs': { ...nurse, experiences: Array.from({ length: 8 }, (_, i) => job(`Shift Leader ${i + 1}`, `Care Home ${i + 1}`, 'Bendigo', String(2008 + i), String(2009 + i), `- Led the afternoon shift for ward ${i + 1} and wrote the handover notes for the night staff, the families and the visiting doctors.\n- Trained new carers.\n- Ordered supplies within a budget of $${i + 2},500 a month.`)) },
  accents: { ...nurse, name: 'Nguyễn Thị Ánh-Łucja Çelik', school: 'Đại học Đà Nẵng', languages: 'Tiếng Việt, Français, Türkçe', experiences: [{ ...nurse.experiences![0], companyName: 'Bệnh viện Hoà Bình', role: 'Infirmière diplômée', description: 'Chăm sóc bệnh nhân sau phẫu thuật. Formée à la réanimation à Besançon.' }] },
};
