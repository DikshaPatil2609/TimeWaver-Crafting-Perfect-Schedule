import React, { useEffect, useState } from "react";
import {
  generateFinalSchedule as generateFromUtils,
  computeScore as computeScoreFromUtils,
} from "../../utils/scheduler";
import axios from "axios";
import { useNavigate, useParams } from "react-router-dom";
import Layout from "../../Component/Layout/Layout";
import {
  FaArrowLeft,
  FaPrint,
  FaMagic,
  FaExclamationTriangle,
  FaFilePdf,
  FaFileExcel,
  FaImage,
  FaEdit,
  FaShare,
} from "react-icons/fa";
import toast from "react-hot-toast";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import * as XLSX from "xlsx";
import { useAuth } from "../../context/auth";
import "../../Styles/View.css";

const ViewProject = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [shuffleTrigger, setShuffleTrigger] = useState(0);
  const [shuffling, setShuffling] = useState(false);
  const [finalSchedules, setFinalSchedules] = useState([]);
  const [auth] = useAuth();

  const customTimeSlots = [
    { from: "09:15", to: "10:15", type: "LEC" },
    { from: "10:15", to: "11:15", type: "LEC" },
    { from: "11:15", to: "11:30", type: "RECESS" },
    { from: "11:30", to: "12:30", type: "LEC" },
    { from: "12:30", to: "01:30", type: "LEC" },
    { from: "01:30", to: "02:15", type: "LUNCH" },
    { from: "02:15", to: "03:15", type: "LEC" },
    { from: "03:15", to: "04:15", type: "LEC" },
  ];
  const generateFinalSchedule = (proj) => generateFromUtils(proj);

  // Fetch project data from API when component mounts
  useEffect(() => {
    const fetchProject = async () => {
      setLoading(true);
      try {
        const { data } = await axios.get(`http://localhost:3001/ac/view/${id}`);
        if (data && data.success) {
          setProject(data.project);
        } else {
          toast.error("Project load failed!");
        }
      } catch (error) {
        console.error("Project load failed:", error);
        toast.error("Project load failed!");
      } finally {
        setLoading(false);
      }
    };

    if (id) fetchProject();
  }, [id]);

  // Run multiple randomized attempts of generateFinalSchedule and pick the best
  const handleShuffle = async (iterations = 30) => {
    if (!project) {
      toast.error("No project loaded to shuffle");
      return;
    }
    setShuffling(true);
    try {
      let best = null;
      let bestScore = Infinity;
      let bestBreakdown = null;

      const computeScore = (candidate) => {
        // candidate: array of classStates with schedule and extraPending
        const days = [
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
        ];

        let unassigned = 0;
        const teacherSlotCounts = {}; // key: `${day}-${sIdx}-${teacherId}` -> count
        const labSlotCounts = {}; // key: `${day}-${sIdx}-${labId}` -> count
        const hallSlotCounts = {}; // key: `${day}-${sIdx}-${hallId}` -> count
        const teacherTotalSlots = {}; // teacherId -> total assigned slots

        candidate.forEach((cls) => {
          if (cls.extraPending) unassigned += cls.extraPending.length;
          const schedule = cls.schedule || {};
          days.forEach((day) => {
            const daySched = schedule[day] || [];
            daySched.forEach((cell, sIdx) => {
              if (!cell) return;
              if (cell.type === "P" && cell.isFirst) {
                // practical covers sIdx and sIdx+1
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
                // lecture hall conflict: use class-level lectureHallId if present
                if (cls.lectureHallId) {
                  const hk = `${day}-${sIdx}-${cls.lectureHallId}`;
                  hallSlotCounts[hk] = (hallSlotCounts[hk] || 0) + 1;
                }
              }
            });
          });
        });

        // Count conflicts: any slot count > 1 indicates a conflict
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

        // teacher load variance (preference for balanced load)
        const loads = Object.values(teacherTotalSlots);
        let variance = 0;
        if (loads.length > 0) {
          const mean = loads.reduce((a, b) => a + b, 0) / loads.length;
          variance =
            loads.reduce((s, x) => s + Math.pow(x - mean, 2), 0) / loads.length;
        }

        // score weights (tunable)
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

      for (let i = 0; i < iterations; i++) {
        // Each call uses internal randomness in generateFinalSchedule
        const candidate = generateFinalSchedule(project);
        const { score, breakdown } = computeScore(candidate);

        if (score < bestScore) {
          bestScore = score;
          best = candidate;
          bestBreakdown = breakdown;
          // stop early if perfect
          if (bestScore === 0) break;
        }
      }

      if (best) setFinalSchedules(best);

      if (bestScore === 0) {
        toast.success("Shuffle done — perfect assignment (no unassigned load)");
      } else if (bestBreakdown) {
        toast(
          `Shuffle complete — score ${bestScore}. Unassigned: ${bestBreakdown.unassigned}, TeacherConflicts: ${bestBreakdown.teacherConflicts}, LabConflicts: ${bestBreakdown.labConflicts}, HallConflicts: ${bestBreakdown.hallConflicts}`,
        );
      } else {
        toast("Shuffle complete — no improvement found");
      }
    } catch (error) {
      console.error("Shuffle error:", error);
      toast.error("Shuffle failed");
    } finally {
      setShuffling(false);
    }
  };

  useEffect(() => {
    if (project) setFinalSchedules(generateFinalSchedule(project));
    else console.warn("ViewProject: no project received from API");
  }, [project, shuffleTrigger]);

  useEffect(() => {
    console.log("finalSchedules updated", { finalSchedules });
  }, [finalSchedules]);

  const getTeacherShortName = (id) => {
    const t = project?.teachers.find((t) => String(t._id) === String(id));
    return t ? t.shortName : "TBA";
  };

  const getLabName = (id) => {
    if (!id) return "";
    const l = project?.labs?.find((x) => String(x._id) === String(id));
    return l ? l.name : "";
  };

  const getLectureHallName = (id) => {
    if (!id) return "";
    const h = project?.lectureHalls?.find((x) => String(x._id) === String(id));
    return h ? h.name : "";
  };

  if (loading)
    return (
      <Layout>
        <div className="p-5 text-center">Loading Data...</div>
      </Layout>
    );

  return (
    <Layout>
      <div className="container p-0 px-md-5">
        <div className="d-flex justify-content-between align-items-center mb-2 d-print-none mt-0">
          <div
            className="d-flex align-items-center gap-2 text-muted shadow-sm px-3 py-2 bg-white rounded-pill"
            style={{ cursor: "pointer" }}
            onClick={() => navigate(-1)}
          >
            <FaArrowLeft /> <span className="small fw-bold">Dashboard</span>
          </div>

          {auth.user.role === 1 && (
            <div className="d-flex gap-2">
              <button
                className="btn btn-info text-white fw-bold shadow-sm"
                onClick={() => handleShuffle(40)}
                disabled={shuffling}
              >
                <FaMagic /> {shuffling ? "Shuffling..." : "Shuffle"}
              </button>
              <button
                className="btn btn-warning fw-bold shadow-sm"
                onClick={() => navigate(`/project/academic/update/${id}`)}
              >
                <FaEdit /> Edit
              </button>
            </div>
          )}
        </div>

        {finalSchedules.map((clsSch, idx) => (
          <div key={idx} className="mb-5 p-4 class-page-container  ">
            <div className="d-flex flex-wrap gap-2 w-100 w-md-auto justify-content-center justify-content-md-end mb-2">
              {[
                {
                  icon: <FaShare />,
                  label: "Share",
                  onClick: () => sharePDF(`content-${idx}`, clsSch.className),
                  type: "dark",
                },
                {
                  icon: <FaFilePdf />,
                  label: "PDF",
                  onClick: () =>
                    downloadPDF(`content-${idx}`, clsSch.className),
                  type: "danger",
                },
                {
                  icon: <FaFileExcel />,
                  label: "Excel",
                  onClick: () => downloadExcel(idx, clsSch.className),
                  type: "success",
                },
                {
                  icon: <FaImage />,
                  label: "Image",
                  onClick: () =>
                    downloadImage(`content-${idx}`, clsSch.className),
                  type: "primary",
                },
                {
                  icon: <FaPrint />,
                  label: "Print",
                  onClick: () => window.print(),
                  type: "outline-dark",
                },
              ].map((btn, i) => (
                <button
                  key={i}
                  className={`btn btn-sm btn-${btn.type} d-flex flex-column flex-md-column align-items-center small-btn`}
                  onClick={btn.onClick}
                >
                  {btn.icon}
                  <span className="small-text">{btn.label}</span>
                </button>
              ))}
            </div>

            <div
              className="bg-white mb-1 time-div-1 "
              style={{ position: "relative", minHeight: "500px" }}
            >
              <div
                id={`content-${idx}`}
                className="p-4 border mx-auto time-div-2"
                style={{ maxWidth: "1050px", color: "black" }}
              >
                <div className="text-center mb-4">
                  <img
                    src="https://tse4.mm.bing.net/th/id/OIP.0VFIMCOrCqZVFEEPzXDtcgHaDh?pid=Api&P=0&h=180"
                    alt="Logo"
                    style={{ height: "70px" }}
                    className="mb-2"
                  />

                  <h4 className="fw-bold mb-0 text-dark">
                    BHARATI VIDYAPEETH'S COLLEGE OF ENGINEERING, KOLHAPUR
                  </h4>
                  <p className="mb-0 fw-bold text-uppercase">
                    Department of{" "}
                    {project.deparmentName ||
                      "Computer Science and Engineering"}
                  </p>

                  <div className="d-flex justify-content-center gap-4 align-items-center mt-2  fw-bold small">
                    <span>TIME TABLE </span>
                    <span>
                      {" "}
                      CLASS - {clsSch.className} ({project.deparmentName})
                    </span>
                    <span>W.E.F - 01/01/2026</span>
                    <span>
                      Academic Year {project.academicYear} (SEM{" "}
                      {clsSch.semester})
                    </span>
                  </div>
                </div>

                <div
                  className="table-responsive"
                  style={{ WebkitOverflowScrolling: "touch" }}
                >
                  <table
                    className="table table-bordered border-dark border-3 text-center align-middle mb-0"
                    id={`table-${idx}`}
                  >
                    <thead className="border-3">
                      <tr className="bg-light border-3">
                        <th style={{ width: "80px" }}>Day \ Time</th>
                        {customTimeSlots.map((slot, i) => (
                          <th key={i} className="small border-3">
                            {slot.from} - {slot.to}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="border-3">
                      {[
                        "Monday",
                        "Tuesday",
                        "Wednesday",
                        "Thursday",
                        "Friday",
                        "Saturday",
                      ].map((day, dIdx) => (
                        <tr
                          key={day}
                          style={{ height: "100px" }}
                          className="border-3"
                        >
                          <td
                            className="fw-bold bg-light border-3"
                            style={{ width: "60px" }}
                          >
                            {day.substring(0, 3)}
                          </td>
                          {customTimeSlots.map((slot, sIdx) => {
                            if (
                              slot.type === "RECESS" ||
                              slot.type === "LUNCH"
                            ) {
                              if (dIdx === 0) {
                                return (
                                  <td
                                    key={sIdx}
                                    rowSpan={6}
                                    className="fw-bold bg-white border-3"
                                    style={{
                                      writingMode: "vertical-rl",
                                      textOrientation: "upright",
                                      letterSpacing: "70px",
                                      fontSize: "18px",
                                      verticalAlign: "middle",
                                      border: "1.2px solid black",
                                      width: "60px",
                                    }}
                                  >
                                    {slot.type}
                                  </td>
                                );
                              }
                              return null;
                            }

                            const cell = clsSch.schedule[day]?.[sIdx];

                            if (cell?.type === "P" && !cell.isFirst)
                              return null;
                            if (cell?.type === "P" && cell.isFirst) {
                              return (
                                <td
                                  key={sIdx}
                                  colSpan={2}
                                  className="p-1 border-3"
                                >
                                  <div
                                    className="d-flex flex-column text-center justify-content-center h-100"
                                    style={{ fontSize: "11px" }}
                                  >
                                    {cell.batchAssignment.map((ba, bi) => (
                                      <div key={bi} className="fw-bold">
                                        {ba.subjectName} (P){" "}
                                        {getTeacherShortName(ba.teacher)} -{" "}
                                        {ba.batchName}
                                        {ba.labId && (
                                          <span className="text-muted small">
                                            {" "}
                                            - {getLabName(ba.labId)}
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </td>
                              );
                            }

                            if (cell?.type === "L" || cell?.type === "T") {
                              return (
                                <td key={sIdx} className="p-1">
                                  <div style={{ fontSize: "12px" }}>
                                    <span className="fw-bold">
                                      {cell.subject.subjectName}
                                    </span>
                                    <span>
                                      {" "}
                                      {getTeacherShortName(
                                        cell.subject.assignedTeachers
                                          .lectureTeacher,
                                      )}
                                    </span>
                                    {clsSch.lectureHallId && (
                                      <div className="small text-muted">
                                        Hall:{" "}
                                        {getLectureHallName(
                                          clsSch.lectureHallId,
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              );
                            }

                            return (
                              <td key={sIdx} className="text-muted small">
                                {" "}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="d-flex justify-content-between mt-5 pt-4 px-5 fw-bold text-uppercase small">
                  <div className="text-center">
                    <div style={{ height: "40px" }}></div>
                    <p>Exam Coordinator</p>
                  </div>
                  <div className="text-center">
                    <div style={{ height: "40px" }}></div>
                    <p>H.O.D.</p>
                  </div>
                  <div className="text-center">
                    <div style={{ height: "40px" }}></div>
                    <p>Principal</p>
                  </div>
                </div>
              </div>
            </div>

            {clsSch.extraPending.length > 0 && (
              <div className="mt-0 p-2 bg-light border-start border-danger border-4 d-print-none">
                <span className="text-danger fw-bold small">
                  <FaExclamationTriangle /> Unassigned Load:
                </span>
                <p className="mb-0 small text-muted">
                  {clsSch.extraPending.join(", ")}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
    </Layout>
  );
};

export default ViewProject;
