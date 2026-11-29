import { Suspense, lazy, useEffect } from "react";
import { BrowserRouter as Router, Routes, Route, useLocation } from "react-router-dom";
import { useAuthBootstrap } from "@/hooks/useAuthBootstrap";
import { RequireAdmin, RequireAuth } from "@/components/layout/RouteGuards";
import { RouteSeo } from "@/components/layout/RouteSeo";
import { PageLoader } from "@/components/ui/Feedback";

// The home page is the one a first-time visitor lands on, so it stays in the
// opening bundle. Every other screen is fetched when it is opened, which keeps
// the first download — and the first paint — small.
import Landing from "@/pages/Landing";

const Login = lazy(() => import("@/pages/Login"));
const OfficerLogin = lazy(() => import("@/pages/OfficerLogin"));
const Elections = lazy(() => import("@/pages/Elections"));
const ElectionDetail = lazy(() => import("@/pages/ElectionDetail"));
const Results = lazy(() => import("@/pages/Results"));
const Profile = lazy(() => import("@/pages/Profile"));
const NotFound = lazy(() => import("@/pages/NotFound"));

const AdminDashboard = lazy(() => import("@/pages/admin/AdminDashboard"));
const AdminInsights = lazy(() => import("@/pages/admin/AdminInsights"));
const NewElection = lazy(() => import("@/pages/admin/NewElection"));
const EditElection = lazy(() => import("@/pages/admin/EditElection"));
const AdminResults = lazy(() => import("@/pages/admin/AdminResults"));
const AdminVoters = lazy(() => import("@/pages/admin/AdminVoters"));
const AdminAudit = lazy(() => import("@/pages/admin/AdminAudit"));
const DeletedElections = lazy(() => import("@/pages/admin/DeletedElections"));

/** Reset scroll position whenever the route changes. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);
  return null;
}

export default function App() {
  useAuthBootstrap();

  return (
    <Router>
      <ScrollToTop />
      <RouteSeo />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/officer/login" element={<OfficerLogin />} />

          <Route path="/elections" element={<Elections />} />
          <Route path="/elections/:id" element={<ElectionDetail />} />
          <Route path="/elections/:id/results" element={<Results />} />

          <Route
            path="/profile"
            element={
              <RequireAuth>
                <Profile />
              </RequireAuth>
            }
          />

          <Route
            path="/admin"
            element={
              <RequireAdmin>
                <AdminDashboard />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/voters"
            element={
              <RequireAdmin>
                <AdminVoters />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/insights"
            element={
              <RequireAdmin>
                <AdminInsights />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/audit"
            element={
              <RequireAdmin>
                <AdminAudit />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/deleted"
            element={
              <RequireAdmin>
                <DeletedElections />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/elections/new"
            element={
              <RequireAdmin>
                <NewElection />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/elections/:id"
            element={
              <RequireAdmin>
                <EditElection />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/elections/:id/results"
            element={
              <RequireAdmin>
                <AdminResults />
              </RequireAdmin>
            }
          />

          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </Router>
  );
}
