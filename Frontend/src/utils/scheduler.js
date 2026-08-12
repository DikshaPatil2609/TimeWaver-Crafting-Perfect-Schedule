export function generateFinalSchedule(proj) {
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

  const projectSessionTypes = proj.sessionTypes || {
    lectureDuration: 1,
    tutorialDuration: 1,
    practicalDuration: 2,
  };

  const classStates = classes.map((cls) => ({
    ...cls,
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

  // helper: check if a range of slots are free for a teacher and/or lab
  function slotsFree(day, startIdx, duration, teacherId, labId) {
    for (let offset = 0; offset < duration; offset++) {
      const idx = startIdx + offset;
      const slot = timeSlots[idx];
      if (!slot || slot.type === "RECESS" || slot.type === "LUNCH")
        return false;
      if (teacherId && teacherBusySlots[`${day}-${idx}-${teacherId}`])
        return false;
      if (labId && labBusySlots[`${day}-${idx}-${labId}`]) return false;
    }
    return true;
  }

  days.forEach((day, dayIdx) => {
    const subjectDoneTodayPerClass = {};
    const practicalDoneTodayPerClass = {};

    timeSlots.forEach((slot, sIdx) => {
      if (slot.type === "RECESS" || slot.type === "LUNCH") return;

      // We'll attempt practicals at candidate start indices where enough slots exist
      // For compatibility with earlier behavior, prefer the earlier mid-day index if present
      const candidatePracStarts = [3, 0, 1, 2, 4, 6];

      // Practical allocation pass
      for (let cls of [...classStates].sort(() => Math.random() - 0.5)) {
        if (practicalDoneTodayPerClass[cls._id]) continue;
        if (day === "Saturday" && cls.saturdayProject) continue;

        // determine practical duration per batch later when assigning
        // 1) sameAllSubs: single subject for all batches
        const sameAllSubs = (cls.subjects || []).filter(
          (s) => s.pracLeft > 0 && s.sameBatchPractical,
        );
        if (sameAllSubs.length > 0) {
          const sub = sameAllSubs[0];
          // prefer teacher's cabin lab if available
          const tId = sub.assignedTeachers?.practicalTeacher;
          const teacherObj = proj.teachers?.find(
            (t) => String(t._id) === String(tId),
          );
          const preferredLab =
            teacherObj?.locationLabId ||
            sub.labRoom ||
            (cls.batches && cls.batches[0] && cls.batches[0].labId);
          // pick a start slot that has enough consecutive slots according to practicalDuration
          const duration = projectSessionTypes.practicalDuration || 2;
          for (const startIdx of candidatePracStarts) {
            const nextSlot = timeSlots[startIdx + duration - 1];
            if (!nextSlot) continue;
            if (!slotsFree(day, startIdx, duration, tId, preferredLab))
              continue;
            // assign
            const batchAssignments = (cls.batches || []).map((batch) => ({
              batchName: batch.batchName,
              subjectName: sub.subjectName,
              teacher: tId,
              subRef: sub,
              labId: preferredLab,
            }));
            batchAssignments.forEach((item) => {
              for (let off = 0; off < duration; off++) {
                teacherBusySlots[`${day}-${startIdx + off}-${item.teacher}`] =
                  true;
                if (item.labId)
                  labBusySlots[`${day}-${startIdx + off}-${item.labId}`] = true;
              }
            });
            sub.pracLeft -= 1;
            cls.schedule[day] = cls.schedule[day] || [];
            cls.schedule[day][startIdx] = {
              type: "P",
              isFirst: true,
              batchAssignment: batchAssignments,
            };
            for (let off = 1; off < duration; off++)
              cls.schedule[day][startIdx + off] = { type: "P", isFirst: false };
            practicalDoneTodayPerClass[cls._id] = true;
            break;
          }
          if (practicalDoneTodayPerClass[cls._id]) continue;
        }

        // 2) per-batch greedy assignment honoring remaining pracLeft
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

        // try preferred start indices
        let assignedAll = false;
        for (const startIdx of candidatePracStarts) {
          // attempt to assign all batches at this startIdx with possibly varying duration per batch
          const batchAssignments = [];
          let okAll = true;
          for (let bIdx = 0; bIdx < (cls.batches || []).length; bIdx++) {
            const batch = cls.batches[bIdx];
            let assigned = null;
            for (let c = 0; c < candidates.length; c++) {
              const idx = (c + shift) % candidates.length;
              const sub = candidates[idx];

              // determine teacher for this batch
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

              const teacherObj = proj.teachers?.find(
                (t) => String(t._id) === String(tId),
              );
              const preferredLab =
                teacherObj?.locationLabId ||
                (batch && batch.labId) ||
                sub.labRoom;

              // determine duration for this batch: batch override > subject override > project default
              const batchDur =
                (batch && batch.practicalDuration) ||
                sub.practicalDuration ||
                projectSessionTypes.practicalDuration ||
                2;

              if (!slotsFree(day, startIdx, batchDur, tId, preferredLab))
                continue;

              assigned = {
                batchName: batch.batchName,
                subjectName: sub.subjectName,
                teacher: tId,
                subRef: sub,
                labId: preferredLab,
                duration: batchDur,
              };
              break;
            }
            if (assigned) batchAssignments.push(assigned);
            else {
              okAll = false;
              break;
            }
          }

          if (okAll && batchAssignments.length === (cls.batches || []).length) {
            // reserve slots for each batch's duration
            batchAssignments.forEach((item) => {
              for (let off = 0; off < item.duration; off++) {
                teacherBusySlots[`${day}-${startIdx + off}-${item.teacher}`] =
                  true;
                if (item.labId)
                  labBusySlots[`${day}-${startIdx + off}-${item.labId}`] = true;
              }
              // decrement pracLeft proportionally
              item.subRef.pracLeft -= 1 / ((cls.batches || []).length || 1);
            });
            cls.schedule[day] = cls.schedule[day] || [];
            cls.schedule[day][startIdx] = {
              type: "P",
              isFirst: true,
              batchAssignment: batchAssignments,
            };
            // mark subsequent slots as occupied; choose max duration among batches to fill contiguous blocks visually
            const maxDur = Math.max(
              ...batchAssignments.map((x) => x.duration || 1),
            );
            for (let off = 1; off < maxDur; off++)
              cls.schedule[day][startIdx + off] = { type: "P", isFirst: false };
            practicalDoneTodayPerClass[cls._id] = true;
            assignedAll = true;
            break;
          }
        }

        if (assignedAll) continue;
      }

      // Tutorial & Lecture pass per original logic but prefer per-batch tutorial duration if relevant (tutorials are one-hour by default)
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

        // Lecture assignment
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

export function computeScore(candidate, proj) {
  const timeSlots =
    proj.timeSlots && proj.timeSlots.length ? proj.timeSlots : [];
  const days = [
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
    days.forEach((day) => {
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
}
