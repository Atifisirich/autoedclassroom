import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useSession } from './lib/session';
import { Shell } from './ui/Shell';
import Login from './pages/Login';
import Home from './pages/Home';

// Classroom (board kiosk + mentor phone)
const EnoteApp = lazy(() => import('./enote/EnoteApp'));
const BoardKiosk = lazy(() => import('./pages/classroom/BoardKiosk'));
const MentorRemote = lazy(() => import('./pages/classroom/MentorRemote'));
const BoardDemos = lazy(() => import('./pages/classroom/BoardDemos'));
const ClassDesk = lazy(() => import('./pages/classroom/ClassDesk'));
// Student + parent
const StudentHome = lazy(() => import('./pages/student/StudentHome'));
const StudentLive = lazy(() => import('./pages/student/StudentLive'));
const StudentNotes = lazy(() => import('./pages/student/StudentNotes'));
const StudentWorksheets = lazy(() => import('./pages/student/StudentWorksheets'));
const StudentWorksheet = lazy(() => import('./pages/student/StudentWorksheet'));
const StudentTutor = lazy(() => import('./pages/student/StudentTutor'));
const StudentExams = lazy(() => import('./pages/student/StudentExams'));
const StudentExam = lazy(() => import('./pages/student/StudentExam'));
const StudentSkills = lazy(() => import('./pages/student/StudentSkills'));
const ParentHome = lazy(() => import('./pages/parent/ParentHome'));
const ParentReplay = lazy(() => import('./pages/parent/ParentReplay'));
// Staff
const StudioList = lazy(() => import('./pages/studio/StudioList'));
const StudioEditor = lazy(() => import('./pages/studio/StudioEditor'));
const Upskilling = lazy(() => import('./pages/studio/Upskilling'));
const ExamsDesk = lazy(() => import('./pages/staff/ExamsDesk'));
const ExamReview = lazy(() => import('./pages/staff/ExamReview'));
const ReportCards = lazy(() => import('./pages/staff/ReportCards'));
const CoordinatorDesk = lazy(() => import('./pages/agents/CoordinatorDesk'));
const PrincipalDesk = lazy(() => import('./pages/agents/PrincipalDesk'));
const GroupDesk = lazy(() => import('./pages/agents/GroupDesk'));
const WellbeingDesk = lazy(() => import('./pages/agents/WellbeingDesk'));
const AdminSettings = lazy(() => import('./pages/admin/AdminSettings'));
const AdminConsent = lazy(() => import('./pages/admin/AdminConsent'));
const AdminCost = lazy(() => import('./pages/admin/AdminCost'));
const AdminPrivacy = lazy(() => import('./pages/admin/AdminPrivacy'));
const AdminInspection = lazy(() => import('./pages/admin/AdminInspection'));
const AdminTeacherIds = lazy(() => import('./pages/admin/AdminTeacherIds'));
const StudentPractice = lazy(() => import('./pages/student/StudentPractice'));
const PlanBoard = lazy(() => import('./pages/coordinator/PlanBoard'));
const CoverageBoard = lazy(() => import('./pages/coordinator/CoverageBoard'));
const TeacherQuality = lazy(() => import('./pages/coordinator/TeacherQuality'));
const BlueprintStudio = lazy(() => import('./pages/studio/BlueprintStudio'));

export function App() {
  const { loading, me } = useSession();
  if (loading) return <div className="center-screen muted">Loading AutoEd Classroom…</div>;
  if (!me) return <Login />;
  return (
    <Suspense fallback={<div className="center-screen muted">Loading…</div>}>
      <Routes>
        {/* full-screen surfaces (no shell) */}
        <Route path="/board/:classroomId" element={<BoardKiosk />} />
        <Route path="/mentor/:classroomId" element={<MentorRemote />} />
        <Route path="/enote" element={<EnoteApp />} />
        <Route path="/student/live" element={<StudentLive />} />
        <Route path="/student/exam/:examId" element={<StudentExam />} />
        <Route element={<Shell />}>
          <Route path="/" element={<Home />} />
          <Route path="/class" element={<ClassDesk />} />
          <Route path="/board-demos" element={<BoardDemos />} />
          <Route path="/student" element={<StudentHome />} />
          <Route path="/student/notes" element={<StudentNotes />} />
          <Route path="/student/worksheets" element={<StudentWorksheets />} />
          <Route path="/student/worksheet/:assignmentId" element={<StudentWorksheet />} />
          <Route path="/student/tutor" element={<StudentTutor />} />
          <Route path="/student/exams" element={<StudentExams />} />
          <Route path="/student/skills" element={<StudentSkills />} />
          <Route path="/parent" element={<ParentHome />} />
          <Route path="/parent/replay/:sectionId/:scriptId" element={<ParentReplay />} />
          <Route path="/studio" element={<StudioList />} />
          <Route path="/studio/:scriptId" element={<StudioEditor />} />
          <Route path="/upskilling" element={<Upskilling />} />
          <Route path="/exams" element={<ExamsDesk />} />
          <Route path="/exams/:examId" element={<ExamReview />} />
          <Route path="/report-cards" element={<ReportCards />} />
          <Route path="/coordinator" element={<CoordinatorDesk />} />
          <Route path="/principal" element={<PrincipalDesk />} />
          <Route path="/group" element={<GroupDesk />} />
          <Route path="/wellbeing" element={<WellbeingDesk />} />
          <Route path="/admin" element={<AdminSettings />} />
          <Route path="/admin/consent" element={<AdminConsent />} />
          <Route path="/admin/cost" element={<AdminCost />} />
          <Route path="/admin/privacy" element={<AdminPrivacy />} />
          <Route path="/admin/inspection" element={<AdminInspection />} />
          <Route path="/admin/teacher-ids" element={<AdminTeacherIds />} />
          <Route path="/student/practice/:setId" element={<StudentPractice />} />
          <Route path="/coordinator/plan" element={<PlanBoard />} />
          <Route path="/coordinator/coverage" element={<CoverageBoard />} />
          <Route path="/coordinator/quality" element={<TeacherQuality />} />
          <Route path="/blueprints" element={<BlueprintStudio />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
