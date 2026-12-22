import mongoose, { Schema, InferSchemaType, Model } from 'mongoose';

const ProjectSchema = new Schema({
  name: { type: String, required: true },
  description: { type: String, default: '' },
  summary: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
});

const ExperienceSchema = new Schema({
  companyName: { type: String, required: true },
  role: { type: String, required: true },
  location: { type: String, default: '' },
  timeFrom: { type: String, default: '' },
  timeTo: { type: String, default: '' },
  description: { type: String, default: '' },
  summary: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  normalizedTimeTo: { type: String, default: '' },
  normalizedTimeToSortKey: { type: Number, default: null },
  normalizedTimeToIsPresent: { type: Boolean, default: false },
  normalizedTimeToSource: { type: String, default: '' },
});

const ProfileSchema = new Schema({
  name: { type: String, default: '' },
  major: { type: String, default: '' },
  school: { type: String, default: '' },
  studyPeriod: { type: String, default: '' },
  email: { type: String, default: '' },
  workEmail: { type: String, default: '' },
  phone: { type: String, default: '' },
  website: { type: String, default: '' },
  linkedin: { type: String, default: '' },
  profileSummary: { type: String, default: '' },
  skills: { type: String, default: '' },
  languages: { type: String, default: '' },
  projects: { type: [ProjectSchema], default: [] },
  experiences: { type: [ExperienceSchema], default: [] },
});

const UserSchema = new Schema({
  username: { type: String, required: true, unique: true, index: true },
  passwordHash: { type: String, required: true },
  /** Goes up when the password changes or the person signs out everywhere; older sign-in tokens then stop working. */
  sessionVersion: { type: Number, default: 0 },
  /** Counts profile saves, so two that overlap cannot overwrite each other. */
  profileSaves: { type: Number, default: 0 },
  profile: { type: ProfileSchema, default: {} },
  // Answers to recurring application questions (work rights, salary, notice...) reused by Auto Apply.
  /** When the application agent on the person's own computer last reported in. */
  autoApplyWorkerAt: { type: Date, default: null },
  autoApplyPreferences: { type: Schema.Types.Mixed, default: {} },
});

export type Project = InferSchemaType<typeof ProjectSchema>;
export type Experience = InferSchemaType<typeof ExperienceSchema>;
export type Profile = InferSchemaType<typeof ProfileSchema>;
export type User = InferSchemaType<typeof UserSchema>;

export const UserModel: Model<User> = mongoose.models.User || mongoose.model<User>('User', UserSchema);
