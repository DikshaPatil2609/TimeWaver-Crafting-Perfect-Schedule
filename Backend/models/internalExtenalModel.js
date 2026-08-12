const mongoose = require("mongoose");


const subjectSchema = new mongoose.Schema({
  subjectName: {
    type: String,
    required: true
  },
  paperDuration: {
    type: Number,
    required: true
  }
});


const batchSchema = new mongoose.Schema({
  batchName: {
    type: String,
    required: true
  }
});

const classSchema = new mongoose.Schema({
  className: {
    type: String,
    required: true
  },

  batches: [batchSchema],

  subjects: [subjectSchema]
});

const timeSlotSchema = new mongoose.Schema({
  from: String,
  to: String
});

const examDateSchema = new mongoose.Schema({
  date: String,
  day: String
});

const projectSchema = new mongoose.Schema(
  {
    projectName: String,

    // deparmentName: { type: String, required: true },

    // academicYear: { type: String, required: true },

    user: {
      userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "users"
      },
      userName: String
    },

    totalExamDays: Number,

    examDates: [examDateSchema],

    timeSlots: [timeSlotSchema],

    eachDayPaperLimit: {
      minLimit: { type: Number, min: 1 },
      maxLimit: { type: Number, max: 6 }
    },

    classes: [classSchema]
  },
  { timestamps: true }
);

const Project = mongoose.model("internalExternal", projectSchema);
module.exports = Project;
