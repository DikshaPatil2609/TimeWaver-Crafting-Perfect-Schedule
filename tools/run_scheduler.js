#!/usr/bin/env node
// Run this script from project root: node tools/run_scheduler.js
// It will try to fetch projects from localhost:3001 and 3002, pick the first Academic project,
// run the scheduler (adapted from Frontend/src/pages/academic/View.jsx) and print results.

const portsToTry = [3001, 3002];

async function tryFetch(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    return null;
  }
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function generateFinalSchedule(proj) {
  const classes = proj.classes || [];
  const days = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  const timeSlots =
    proj.timeSlots && proj.timeSlots.length
      ? proj.timeSlots
      : [
          { from: "09:15", to: "10:15", type: "LEC" },
          { from: "10:15", to: "11:15", type: "LEC" },
          { from: "11:15", to: "11:30", type: "RECESS" },
          { from: "11:30", to: "12:30", type: "LEC" },
          { from: "12:30", to: "01:30", type: "LEC" },
          { from: "01:30", to: "02:15", type: "LUNCH" },
          { from: "02:15", to: "03:15", type: "LEC" },
          { from: "03:15", to: "04:15", type: "LEC" },
        ];

  // Deep clone classes so we don't mutate original
  const classStates = classes.map((cls) => ({
    ...clone(cls),
    subjects: (cls.subjects || []).map((s) => ({
      ...s,
      lecLeft: parseInt(s.lecturesPerWeek) || 0,
      pracLeft: parseFloat(s.practicalsPerWeek) || 0,
      tutorialLeft: parseInt(s.tutorialsPerWeek) || 0,
    })),
    schedule: {},
    extraPending: [],
    _lastFirstLectureName: cls._lastFirstLectureName || null,
  }));

  const teacherBusySlots = {};
  const labBusySlots = {};

  days.forEach((day, dayIdx) => {
    const subjectDoneTodayPerClass = {};
    const practicalDoneTodayPerClass = {};

    timeSlots.forEach((slot, sIdx) => {
      if (slot.type === "RECESS" || slot.type === "LUNCH") return;

      const isPracStart = sIdx === 3; // same heuristic as UI
      const nextSlot = timeSlots[sIdx + 1];

      if (isPracStart && nextSlot && nextSlot.type === "LEC") {
        const shuffled = [...classStates].sort(() => Math.random() - 0.5);
        for (let cls of shuffled) {
          if (practicalDoneTodayPerClass[cls._id]) continue;
          if (day === "Saturday" && cls.saturdayProject) continue;

          const sameAllSubs = (cls.subjects || []).filter(
            (s) => s.pracLeft > 0 && s.sameBatchPractical,
          );
          if (sameAllSubs.length > 0) {
            const sub = sameAllSubs[0];
            const tId = sub.assignedTeachers?.practicalTeacher;
            const labId =
              sub.labRoom ||
              (cls.batches && cls.batches[0] && cls.batches[0].labId);
            const labFree =
              !labId ||
              (!labBusySlots[`${day}-${sIdx}-${labId}`] &&
                !labBusySlots[`${day}-${sIdx + 1}-${labId}`]);

            if (
              tId &&
              labFree &&
              !teacherBusySlots[`${day}-${sIdx}-${tId}`] &&
              !teacherBusySlots[`${day}-${sIdx + 1}-${tId}`]
            ) {
              const batchAssignments = (cls.batches || []).map((batch) => ({
                batchName: batch.batchName,
                subjectName: sub.subjectName,
                teacher: tId,
                subRef: sub,
                labId,
              }));
              batchAssignments.forEach((item) => {
                teacherBusySlots[`${day}-${sIdx}-${item.teacher}`] = true;
                teacherBusySlots[`${day}-${sIdx + 1}-${item.teacher}`] = true;
                const labId2 = item.labId || item.subRef.labRoom;
                if (labId2) {
                  labBusySlots[`${day}-${sIdx}-${labId2}`] = true;
                  labBusySlots[`${day}-${sIdx + 1}-${labId2}`] = true;
                }
              });
              sub.pracLeft -= 1;
              cls.schedule[day] = cls.schedule[day] || [];
              cls.schedule[day][sIdx] = {
                type: "P",
                isFirst: true,
                batchAssignment: batchAssignments,
              };
              cls.schedule[day][sIdx + 1] = { type: "P", isFirst: false };
              practicalDoneTodayPerClass[cls._id] = true;
              continue;
            }
          }

          const practicalSubs = (cls.subjects || []).filter(
            (s) => s.pracLeft > 0,
          );
          if (!practicalSubs || practicalSubs.length === 0) continue;

          const shift =
            practicalSubs.length > 0 ? dayIdx % practicalSubs.length : 0;
          const candidates = practicalSubs
            .slice()
            .sort(
              (a, b) =>
                b.pracLeft - a.pracLeft ||
                a.subjectName.localeCompare(b.subjectName),
            );

          let batchAssignments = [];
          let canAssignAllBatches = true;

          for (let bIdx = 0; bIdx < (cls.batches || []).length; bIdx++) {
            const batch = cls.batches[bIdx];
            let assigned = null;
            for (let c = 0; c < candidates.length; c++) {
              const idx = (c + shift) % candidates.length;
              const sub = candidates[idx];

              let tId = undefined;
              if (
                sub.practicalTeachers &&
                Array.isArray(sub.practicalTeachers)
              ) {
                const mapEntry = sub.practicalTeachers.find(
                  (p) => p.batchIndex === bIdx,
                );
                if (mapEntry && mapEntry.teacherId) tId = mapEntry.teacherId;
              }
              if (!tId) tId = sub.assignedTeachers?.practicalTeacher;

              const labId = (batch && batch.labId) || sub.labRoom;
              const labFree =
                !labId ||
                (!labBusySlots[`${day}-${sIdx}-${labId}`] &&
                  !labBusySlots[`${day}-${sIdx + 1}-${labId}`]);

              if (
                tId &&
                labFree &&
                !teacherBusySlots[`${day}-${sIdx}-${tId}`] &&
                !teacherBusySlots[`${day}-${sIdx + 1}-${tId}`]
              ) {
                assigned = {
                  batchName: batch.batchName,
                  subjectName: sub.subjectName,
                  teacher: tId,
                  subRef: sub,
                  labId,
                };
                break;
              }
            }
            if (assigned) batchAssignments.push(assigned);
            else {
              canAssignAllBatches = false;
              break;
            }
          }

          if (
            canAssignAllBatches &&
            batchAssignments.length === (cls.batches || []).length
          ) {
            batchAssignments.forEach((item) => {
              teacherBusySlots[`${day}-${sIdx}-${item.teacher}`] = true;
              teacherBusySlots[`${day}-${sIdx + 1}-${item.teacher}`] = true;
              const labId2 = item.labId || item.subRef.labRoom;
              if (labId2) {
                labBusySlots[`${day}-${sIdx}-${labId2}`] = true;
                labBusySlots[`${day}-${sIdx + 1}-${labId2}`] = true;
              }
              item.subRef.pracLeft -= 1 / ((cls.batches || []).length || 1);
            });
            cls.schedule[day] = cls.schedule[day] || [];
            cls.schedule[day][sIdx] = {
              type: "P",
              isFirst: true,
              batchAssignment: batchAssignments,
            };
            cls.schedule[day][sIdx + 1] = { type: "P", isFirst: false };
            practicalDoneTodayPerClass[cls._id] = true;
            continue;
          }
        }
      }

      // Tutorial assignment (one-hour) for remaining slots — place tutorials before lectures
      classStates.forEach((cls) => {
        cls.schedule[day] = cls.schedule[day] || [];
        if (cls.schedule[day][sIdx]) return;

        const availableTutSubs = (cls.subjects || []).filter((s) => {
          const tId = s.assignedTeachers?.tutorialTeacher;
          return (
            s.tutorialLeft > 0 &&
            tId &&
            !subjectDoneTodayPerClass[`${cls._id}-${s.subjectName}`] &&
            !teacherBusySlots[`${day}-${sIdx}-${tId}`]
          );
        });

        if (availableTutSubs.length > 0) {
          availableTutSubs.sort((a, b) => b.tutorialLeft - a.tutorialLeft);
          const tutSub = availableTutSubs[0];
          const tId = tutSub.assignedTeachers.tutorialTeacher;
          teacherBusySlots[`${day}-${sIdx}-${tId}`] = true;
          subjectDoneTodayPerClass[`${cls._id}-${tutSub.subjectName}`] = true;
          tutSub.tutorialLeft -= 1;
          cls.schedule[day][sIdx] = { type: "T", subject: tutSub };
          return;
        }

        // Lecture assignment for remaining slots
        cls.schedule[day] = cls.schedule[day] || [];
        if (cls.schedule[day][sIdx]) return;

        const availableLecSubs = (cls.subjects || []).filter((s) => {
          const tId = s.assignedTeachers?.lectureTeacher;
          return (
            s.lecLeft > 0 &&
            !subjectDoneTodayPerClass[`${cls._id}-${s.subjectName}`] &&
            tId &&
            !teacherBusySlots[`${day}-${sIdx}-${tId}`]
          );
        });

        if (availableLecSubs.length > 0) {
          let sorted = availableLecSubs.slice();
          if (sIdx === 0 && cls._lastFirstLectureName) {
            sorted.sort((a, b) => {
              const aIsLast =
                a.subjectName === cls._lastFirstLectureName ? 1 : 0;
              const bIsLast =
                b.subjectName === cls._lastFirstLectureName ? 1 : 0;
              if (aIsLast !== bIsLast) return aIsLast - bIsLast;
              return b.lecLeft - a.lecLeft;
            });
          } else sorted.sort((a, b) => b.lecLeft - a.lecLeft);

          const lecSub = sorted[0];
          const tId = lecSub.assignedTeachers.lectureTeacher;
          teacherBusySlots[`${day}-${sIdx}-${tId}`] = true;
          subjectDoneTodayPerClass[`${cls._id}-${lecSub.subjectName}`] = true;
          lecSub.lecLeft -= 1;
          cls.schedule[day][sIdx] = { type: "L", subject: lecSub };
          if (sIdx === 0) cls._lastFirstLectureName = lecSub.subjectName;
        } else {
          cls.schedule[day][sIdx] = { type: "FREE" };
        }
      });
    });
  });

  classStates.forEach((cls) => {
    (cls.subjects || []).forEach((s) => {
      if (s.lecLeft > 0)
        cls.extraPending.push(`${s.subjectName} (${s.lecLeft} Lec)`);
      if (s.pracLeft > 0.1) cls.extraPending.push(`${s.subjectName} (Prac)`);
      if (s.tutorialLeft > 0) cls.extraPending.push(`${s.subjectName} (Tut)`);
    });
  });

  return classStates;
}

function summarizeSchedules(classStates, proj) {
  const timeSlots =
    proj.timeSlots && proj.timeSlots.length
      ? proj.timeSlots
      : [
          { from: "09:15", to: "10:15", type: "LEC" },
          { from: "10:15", to: "11:15", type: "LEC" },
          { from: "11:15", to: "11:30", type: "RECESS" },
          { from: "11:30", to: "12:30", type: "LEC" },
          { from: "12:30", to: "01:30", type: "LEC" },
          { from: "01:30", to: "02:15", type: "LUNCH" },
          { from: "02:15", to: "03:15", type: "LEC" },
          { from: "03:15", to: "04:15", type: "LEC" },
        ];
  const days = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];

  const teacherMap = {};
  (proj.teachers || []).forEach((t) => {
    teacherMap[String(t._id)] = t;
  });
  const labMap = {};
  (proj.labs || []).forEach((l) => {
    labMap[String(l._id)] = l;
  });

  for (const cls of classStates) {
    console.log("\nClass:", cls.className || cls._id);
    console.log(
      "Unassigned / pending:",
      (cls.extraPending || []).join(", ") || "None",
    );
    for (const day of days) {
      const daySched = cls.schedule[day] || [];
      console.log("\n ", day);
      for (let sIdx = 0; sIdx < timeSlots.length; sIdx++) {
        const slot = timeSlots[sIdx];
        const cell = daySched[sIdx];
        if (!cell) {
          console.log(`   ${sIdx} ${slot.from}-${slot.to} : (empty)`);
          continue;
        }
        if (cell.type === "P" && cell.isFirst) {
          const parts = (cell.batchAssignment || []).map((ba) => {
            const teacher = teacherMap[String(ba.teacher)];
            const tname = teacher
              ? teacher.shortName || teacher.teacherName
              : ba.teacher;
            const labname = ba.labId
              ? labMap[String(ba.labId)]?.name || ba.labId
              : ba.subRef?.labRoom || "TBD";
            return `${ba.batchName}: ${ba.subjectName} (${tname}) @ ${labname}`;
          });
          console.log(
            `   ${sIdx} ${slot.from}-${slot.to} : PRACTICAL -> ${parts.join(" | ")}`,
          );
        } else if (cell.type === "P" && !cell.isFirst) {
          // skip, covered by previous
        } else if (cell.type === "T") {
          const t = cell.subject.assignedTeachers?.tutorialTeacher;
          const tname = teacherMap[String(t)]
            ? teacherMap[String(t)].shortName ||
              teacherMap[String(t)].teacherName
            : t;
          console.log(
            `   ${sIdx} ${slot.from}-${slot.to} : TUTORIAL -> ${cell.subject.subjectName} (${tname})`,
          );
        } else if (cell.type === "L") {
          const t = cell.subject.assignedTeachers?.lectureTeacher;
          const tname = teacherMap[String(t)]
            ? teacherMap[String(t)].shortName ||
              teacherMap[String(t)].teacherName
            : t;
          const hall = cls.lectureHallId ? cls.lectureHallId : null;
          console.log(
            `   ${sIdx} ${slot.from}-${slot.to} : LECTURE -> ${cell.subject.subjectName} (${tname}) ${hall ? "@ Hall:" + hall : ""}`,
          );
        } else if (cell.type === "FREE") {
          console.log(`   ${sIdx} ${slot.from}-${slot.to} : FREE`);
        }
      }
    }
  }
}

(async () => {
  let projects = null;
  let baseUrl = null;
  for (const port of portsToTry) {
    const res = await tryFetch(`http://localhost:${port}/auth/projects`);
    if (res && res.success && Array.isArray(res.projects)) {
      projects = res.projects;
      baseUrl = `http://localhost:${port}`;
      break;
    }
  }
  if (!projects) {
    console.error(
      "Could not fetch projects from backend on ports",
      portsToTry.join(", "),
    );
    process.exit(1);
  }
  const academic =
    projects.find((p) =>
      String(p.projectCategory).toLowerCase().includes("academic"),
    ) || projects[0];
  if (!academic) {
    console.error("No project found");
    process.exit(1);
  }
  console.log(
    "Using project:",
    academic.projectName,
    academic._id,
    "category",
    academic.projectCategory,
    "from",
    baseUrl,
  );

  const projResp = await tryFetch(`${baseUrl}/ac/view/${academic._id}`);
  if (!projResp || !projResp.success) {
    console.error("Failed to fetch project details");
    process.exit(1);
  }
  const project = projResp.project;

  const final = generateFinalSchedule(project);
  summarizeSchedules(final, project);

  // Optionally compute score like the UI
  const computeScore = (candidate) => {
    const timeSlotsLocal =
      project.timeSlots && project.timeSlots.length ? project.timeSlots : [];
    const daysLocal = [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    let unassigned = 0;
    const teacherSlotCounts = {};
    const labSlotCounts = {};
    const hallSlotCounts = {};
    const teacherTotalSlots = {};
    candidate.forEach((cls) => {
      if (cls.extraPending) unassigned += cls.extraPending.length;
      const schedule = cls.schedule || {};
      daysLocal.forEach((day) => {
        const daySched = schedule[day] || [];
        daySched.forEach((cell, sIdx) => {
          if (!cell) return;
          if (cell.type === "P" && cell.isFirst) {
            (cell.batchAssignment || []).forEach((ba) => {
              const t = ba.teacher;
              const lab = ba.labId;
              [sIdx, sIdx + 1].forEach((slotIdx) => {
                if (!t) return;
                const tk = `${day}-${slotIdx}-${t}`;
                teacherSlotCounts[tk] = (teacherSlotCounts[tk] || 0) + 1;
                teacherTotalSlots[t] = (teacherTotalSlots[t] || 0) + 1;
                if (lab) {
                  const lk = `${day}-${slotIdx}-${lab}`;
                  labSlotCounts[lk] = (labSlotCounts[lk] || 0) + 1;
                }
              });
            });
          } else if (cell.type === "L" || cell.type === "T") {
            const t =
              cell.subject?.assignedTeachers?.lectureTeacher ||
              cell.subject?.assignedTeachers?.tutorialTeacher;
            if (t) {
              const tk = `${day}-${sIdx}-${t}`;
              teacherSlotCounts[tk] = (teacherSlotCounts[tk] || 0) + 1;
              teacherTotalSlots[t] = (teacherTotalSlots[t] || 0) + 1;
            }
            if (cls.lectureHallId) {
              const hk = `${day}-${sIdx}-${cls.lectureHallId}`;
              hallSlotCounts[hk] = (hallSlotCounts[hk] || 0) + 1;
            }
          }
        });
      });
    });
    let teacherConflicts = 0;
    Object.values(teacherSlotCounts).forEach((v) => {
      if (v > 1) teacherConflicts += v - 1;
    });
    let labConflicts = 0;
    Object.values(labSlotCounts).forEach((v) => {
      if (v > 1) labConflicts += v - 1;
    });
    let hallConflicts = 0;
    Object.values(hallSlotCounts).forEach((v) => {
      if (v > 1) hallConflicts += v - 1;
    });
    const loads = Object.values(teacherTotalSlots);
    let variance = 0;
    if (loads.length > 0) {
      const mean = loads.reduce((a, b) => a + b, 0) / loads.length;
      variance =
        loads.reduce((s, x) => s + Math.pow(x - mean, 2), 0) / loads.length;
    }
    const score =
      unassigned * 100 +
      teacherConflicts * 20 +
      labConflicts * 15 +
      hallConflicts * 10 +
      Math.round(variance);
    return {
      score,
      breakdown: {
        unassigned,
        teacherConflicts,
        labConflicts,
        hallConflicts,
        variance,
      },
    };
  };

  const { score, breakdown } = computeScore(final);
  console.log("\nScore:", score, "Breakdown:", breakdown);

  // Optimization: run multiple random restarts and pick the best-scoring candidate
  async function optimize(project, attempts = 30) {
    let best = null;
    for (let i = 0; i < attempts; i++) {
      const cand = generateFinalSchedule(project);
      const res = computeScore(cand);
      if (!best || res.score < best.score) {
        best = { score: res.score, breakdown: res.breakdown, candidate: cand };
      }
    }
    return best;
  }

  console.log(
    "\nRunning optimization (random restarts) to reduce conflicts...",
  );
  const attempts = 50;
  const best = await optimize(project, attempts);
  if (best) {
    console.log(
      `\nBest after ${attempts} attempts -> Score: ${best.score} Breakdown:`,
      best.breakdown,
    );
    console.log("\nBest schedule found:");
    summarizeSchedules(best.candidate, project);
  } else {
    console.log("Optimization found no candidate");
  }
})();
