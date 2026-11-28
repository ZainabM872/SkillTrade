import "./App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import ProtectedRoute from "./pages/ProtectedRoute";
import Intro from "./pages/intro";
import Booking from "./pages/booking";
import Sessions from "./pages/sessions";
import SessionDetails from "./pages/session_detail";
import Teach from "./pages/teach";
import Availability from "./pages/availability";
import Signup from "./pages/signup";
import Guidelines from "./pages/community-guidelines";
import Profile from "./pages/profile";
import Settings from "./pages/settings";
import Help from "./pages/help";
import ResetPassword from "./pages/reset-password";
import ResetSent from "./pages/reset-sent";
import SupportSent from "./pages/support-sent";
import ContactSupport from "./pages/contact-support";
import TeachingSessionDetails from "./pages/teaching-session-details";
import CompletedSessionDetails from "./pages/completed-session-details";
import TeachingLocations from "./pages/teaching-locations";
import ChangePassword from "./pages/change-password";

import RateSession from "./pages/rate-session";
import LocationShared from "./pages/location-shared";
import MeetingLocation from "./pages/meeting-location";
import Arrived from "./pages/arrived";
import SessionStarted from "./pages/session-started";
import SkillPointsFaq from "./pages/skill-points-faq";
import ReviewListing from "./pages/review_listing";
import Notifications from "./pages/notifications";
import ReliabilityFaq from "./pages/reliability-faq";

import Home from "./pages/homepage";
import Explore from "./pages/explore";
import BookingFAQ from "./pages/booking-faq";
import CancellationFAQ from "./pages/cancellation-faq";
import NoShowFAQ from "./pages/noshow-faq";
import TeachingFAQ from "./pages/teaching-faq";
import SkillDetail from "./pages/skill-details";
import UserListing from "./pages/user-listing";
import { CurrentUserProvider } from "./user/CurrentUser";

import SkillPoints from "./pages/skill-points";
import { AccountProvider } from "./hooks/AccountSummary";
import Community from "./pages/community";
import { useOnlineStatus } from "./hooks/checkOnlineStatus";

function Protected({ children }) {
  return <ProtectedRoute>{children}</ProtectedRoute>;
}

function App() {
  const online = useOnlineStatus();

  return (
    <BrowserRouter>
      <AccountProvider>
        {!online && (
          <div className="offline-banner">
            You’re offline. We’ll reconnect automatically.
          </div>
        )}
        <CurrentUserProvider>
          <Routes>
            {/* Public routes */}
            <Route path="/" element={<Intro />} />
            <Route path="/login" element={<Intro startAtLogin />} />
            <Route path="/skill-points" element={<SkillPoints />} />
            <Route path="/community" element={<Community />} />
            <Route path="/moderation" element={<Community />} />
            <Route path="/administration" element={<Community />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/guidelines" element={<Guidelines />} />
            <Route path="/reliability-faq" element={<ReliabilityFaq />} />
            <Route path="/skill-points-faq" element={<SkillPointsFaq />} />
            <Route
              path="/points"
              element={<Navigate to="/skill-points" replace />}
            />
            <Route
              path="/reliability"
              element={<Navigate to="/reliability-faq" replace />}
            />
            <Route path="/help" element={<Help />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/reset-sent" element={<ResetSent />} />
            <Route path="/support-sent" element={<SupportSent />} />
            <Route path="/contact-support" element={<ContactSupport />} />
            <Route path="/booking-faq" element={<BookingFAQ />} />
            <Route path="/cancellation-faq" element={<CancellationFAQ />} />
            <Route path="/noshow-faq" element={<NoShowFAQ />} />
            <Route path="/teaching-faq" element={<TeachingFAQ />} />

            {/* Protected routes */}
            <Route
              path="/homepage"
              element={
                <Protected>
                  <Home />
                </Protected>
              }
            />
            <Route
              path="/explore"
              element={
                <Protected>
                  <Explore />
                </Protected>
              }
            />
            <Route
              path="/booking"
              element={
                <Protected>
                  <Booking />
                </Protected>
              }
            />
            <Route
              path="/sessions"
              element={
                <Protected>
                  <Sessions />
                </Protected>
              }
            />
            <Route
              path="/sessions/:id"
              element={
                <Protected>
                  <SessionDetails />
                </Protected>
              }
            />
            <Route
              path="/teach"
              element={
                <Protected>
                  <Teach />
                </Protected>
              }
            />
            <Route
              path="/teach/availability"
              element={
                <Protected>
                  <Availability />
                </Protected>
              }
            />
            <Route
              path="/teach/review-listing"
              element={
                <Protected>
                  <ReviewListing />
                </Protected>
              }
            />
            <Route
              path="/teach/meeting-details"
              element={
                <Protected>
                  <TeachingLocations />
                </Protected>
              }
            />
            <Route
              path="/teaching-locations"
              element={
                <Protected>
                  <TeachingLocations />
                </Protected>
              }
            />
            <Route
              path="/notifications"
              element={
                <Protected>
                  <Notifications />
                </Protected>
              }
            />
            <Route
              path="/profile"
              element={
                <Protected>
                  <Profile />
                </Protected>
              }
            />
            <Route
              path="/settings"
              element={
                <Protected>
                  <Settings />
                </Protected>
              }
            />
            <Route
              path="/teaching-session-details"
              element={
                <Protected>
                  <TeachingSessionDetails />
                </Protected>
              }
            />
            <Route
              path="/session-started"
              element={
                <Protected>
                  <SessionStarted />
                </Protected>
              }
            />
            <Route
              path="/arrived"
              element={
                <Protected>
                  <Arrived />
                </Protected>
              }
            />
            <Route
              path="/meeting-location"
              element={
                <Protected>
                  <MeetingLocation />
                </Protected>
              }
            />
            <Route
              path="/location-shared"
              element={
                <Protected>
                  <LocationShared />
                </Protected>
              }
            />
            <Route
              path="/rate-session"
              element={
                <Protected>
                  <RateSession />
                </Protected>
              }
            />
            <Route
              path="/completed-session-details"
              element={
                <Protected>
                  <CompletedSessionDetails />
                </Protected>
              }
            />
            <Route
              path="/skills/:skillId"
              element={
                <Protected>
                  <SkillDetail />
                </Protected>
              }
            />
            <Route
              path="/mylisting/:listingId"
              element={
                <Protected>
                  <UserListing />
                </Protected>
              }
            />
            <Route
              path="/change-password"
              element={
                <Protected>
                  <ChangePassword />
                </Protected>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </CurrentUserProvider>
      </AccountProvider>
    </BrowserRouter>
  );
}

export default App;
