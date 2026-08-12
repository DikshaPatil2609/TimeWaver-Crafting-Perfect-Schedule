const mongoose = require("mongoose");

const facultyAssignmentSchema = new mongoose.Schema(
  {
    lectureTeacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Teacher",
      default: null,
    },
    practicalTeacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Teacher",
      default: null,
    },
    tutorialTeacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Teacher",
      default: null,
    },
  },
  { _id: false },
);

const subjectSchema = new mongoose.Schema({
  subjectName: { type: String, required: true },
  subjectCode: { type: String },
  lecturesPerWeek: { type: Number, default: 0 },
  tutorialsPerWeek: { type: Number, default: 0 },
  practicalsPerWeek: { type: Number, default: 0 },
  // if true, this subject's practical should be scheduled for all batches together
  sameBatchPractical: { type: Boolean, default: false },

  assignedTeachers: facultyAssignmentSchema,
  // per-batch practical teacher mapping: array aligned to class batches
  // each item: { batchIndex: Number, teacherId: ObjectId }
  practicalTeachers: [
    {
      batchIndex: { type: Number },
      teacherId: { type: mongoose.Schema.Types.ObjectId, ref: "Teacher" },
    },
  ],
  // fallback lab room for a subject (optional) - references a lab _id from the parent project's labs array
  labRoom: { type: mongoose.Schema.Types.ObjectId, default: null },
});

const batchSchema = new mongoose.Schema({
  batchName: { type: String, required: true },
  // optional per-batch lab assignment (references a lab _id in the parent project's labs array)
  labId: { type: mongoose.Schema.Types.ObjectId, default: null },
});

const classSchema = new mongoose.Schema({
  className: { type: String, required: true },
  semester: { type: String, required: true },
  batches: [batchSchema],
  subjects: [subjectSchema],
  // if true, this class keeps Saturday empty (e.g., final-year project classes)
  saturdayProject: { type: Boolean, default: false },
  // optional lecture hall assignment for this class (references lectureHall _id in parent project's lectureHalls array)
  lectureHallId: { type: mongoose.Schema.Types.ObjectId, default: null },
});

const teacherSchema = new mongoose.Schema({
  teacherName: { type: String, required: true },
  shortName: { type: String },
});

const academicProjectSchema = new mongoose.Schema(
  {
    projectName: { type: String, required: true },
    deparmentName: { type: String, required: true },
    academicYear: { type: String, required: true },

    user: {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: "users" },
      userName: String,
    },

    totalClasses: { type: Number, default: 1 },

    classes: [classSchema],

    timeSlots: [{ from: String, to: String }],

    // labs available in the project (managed from the UI). Stored as subdocuments.
    labs: [
      {
        name: { type: String, required: true },
        capacity: { type: Number, default: 0 },
      },
    ],

    // lecture halls available in the project (managed from the UI). Stored as subdocuments.
    lectureHalls: [
      {
        name: { type: String, required: true },
        capacity: { type: Number, default: 0 },
      },
    ],

    teachers: [teacherSchema],

    sessionTypes: {
      lectureDuration: { type: Number, default: 1 },
      tutorialDuration: { type: Number, default: 1 },
      practicalDuration: { type: Number, default: 2 },
    },

    recessSlots: [
      {
        slotIndex: Number,
        label: { type: String, default: "RECESS" },
      },
    ],
  },
  { timestamps: true },
);

const AcademicProject = mongoose.model(
  "AcademicProject",
  academicProjectSchema,
);
module.exports = AcademicProject;
