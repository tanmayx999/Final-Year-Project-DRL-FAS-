import { BrowserRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import ErrorBoundary from "@/components/ErrorBoundary";
import { ThemeProvider } from "@/components/theme-provider";

import Home from "./pages/Home";
import Register from "./pages/Register";
import Verify from "./pages/Verify";
import Admin from "./pages/Admin";
import NotFound from "./pages/NotFound";
import { AIAssistant } from "./components/AIAssistant";
import { useState } from "react";

function App() {
  // Ensures QueryClient is not recreated on re-renders
  const [queryClient] = useState(() => new QueryClient());

  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark" storageKey="spoofguard-theme">
        <BrowserRouter>
          <QueryClientProvider client={queryClient}>
            <TooltipProvider>
              <Toaster />
              <Sonner />
              <AIAssistant />
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/register" element={<Register />} />
                <Route path="/verify" element={<Verify />} />
                <Route path="/admin" element={<Admin />} />
                {/* ADD ALL CUSTOM ROUTES ABOVE THIS */}
                <Route path="*" element={<NotFound />} />
              </Routes>
            </TooltipProvider>
          </QueryClientProvider>
        </BrowserRouter>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
