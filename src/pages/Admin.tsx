import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, Users, UserX, Eye, Trash2, Shield, KeyRound } from "lucide-react";

import ThreeBackground from "@/components/ThreeBackground";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { API_ENDPOINTS, getApiErrorMessage, checkHealthWithFallback } from "@/lib/api";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface UserData {
  user_name: string;
  facial_captures?: Array<{
    challenge_type: string;
    image_data: string;
  }>;
  captures_count?: number;
  preview_image_data?: string | null;
  registered_at: string;
}

interface AdminAuthResponse {
  access_token: string;
  token_type: string;
}

interface AuditLog {
  timestamp: string;
  user_name: string;
  event_type: string;
  status: string;
  details: string;
}

function Admin() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [users, setUsers] = useState<UserData[]>([]);
  const [loading, setLoading] = useState(true);
  const [registerApiOnline, setRegisterApiOnline] = useState<boolean | null>(null);
  const [adminApiKey, setAdminApiKey] = useState(
    localStorage.getItem("adminApiKey") || import.meta.env.VITE_ADMIN_API_KEY || ""
  );
  const [adminUserName, setAdminUserName] = useState(localStorage.getItem("adminUserName") || "admin");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminToken, setAdminToken] = useState(localStorage.getItem("adminToken") || "");
  const [searchTerm, setSearchTerm] = useState("");
  const [sortMode, setSortMode] = useState<"name" | "recent">("recent");
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const [selectedUser, setSelectedUser] = useState<UserData | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const getAdminHeaders = useCallback(() => {
    return {
      "Content-Type": "application/json",
      ...(adminApiKey ? { "x-admin-key": adminApiKey } : {}),
      ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
    };
  }, [adminApiKey, adminToken]);

  const loadUsers = useCallback(async () => {
    try {
      const response = await fetch(API_ENDPOINTS.adminUsers, {
        method: "GET",
        headers: getAdminHeaders(),
      });

      if (response.ok) {
        const data = await response.json();
        setUsers(data.users || []);
      } else {
        // Fallback to localStorage for demo
        const stored = localStorage.getItem("faceRegistrations");
        if (stored) {
          setUsers(JSON.parse(stored));
        }
      }
    } catch (error) {
      console.error("Failed to load users:", error);
      // Fallback to localStorage
      const stored = localStorage.getItem("faceRegistrations");
      if (stored) {
        setUsers(JSON.parse(stored));
      }
      toast({
        title: "Warning",
        description: "Using local data. Backend not available.",
        variant: "default",
      });
    } finally {
      setLoading(false);
    }
  }, [getAdminHeaders, toast]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    const checkHealth = async () => {
      const ok = await checkHealthWithFallback(API_ENDPOINTS.registerHealth);
      setRegisterApiOnline(ok);
    };
    checkHealth();
  }, []);

  const loadAuditLogs = useCallback(async () => {
    try {
      const response = await fetch(API_ENDPOINTS.auditLogList, { headers: getAdminHeaders() });
      if (!response.ok) return;
      const data = await response.json();
      setAuditLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch {
      // keep silent if admin auth not available yet
    }
  }, [getAdminHeaders]);

  useEffect(() => {
    if (adminApiKey || adminToken) {
      loadAuditLogs();
    }
  }, [adminApiKey, adminToken, loadAuditLogs]);

  const saveAdminKey = () => {
    localStorage.setItem("adminApiKey", adminApiKey);
    toast({
      title: "Admin key saved",
      description: "Admin API key saved locally for this browser.",
    });
  };

  const loginAdmin = async () => {
    try {
      const response = await fetch(API_ENDPOINTS.adminLogin, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_name: adminUserName, password: adminPassword }),
      });
      if (!response.ok) {
        throw new Error(await getApiErrorMessage(response, "Invalid admin credentials"));
      }
      const data: AdminAuthResponse = await response.json();
      setAdminToken(data.access_token);
      localStorage.setItem("adminToken", data.access_token);
      localStorage.setItem("adminUserName", adminUserName);
      setAdminPassword("");
      toast({ title: "Admin login successful", description: "Token-based admin session enabled." });
      loadUsers();
      loadAuditLogs();
    } catch (error) {
      toast({
        title: "Admin login failed",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    }
  };

  const deleteUser = async (userName: string) => {
    try {
      const response = await fetch(`${API_ENDPOINTS.adminUsers}/${userName}`, {
        method: "DELETE",
        headers: getAdminHeaders(),
      });

      if (response.ok) {
        setUsers((prev) => prev.filter((user) => user.user_name !== userName));
        toast({
          title: "User deleted",
          description: `${userName} has been removed from the system.`,
        });
      } else {
        const errorMsg = await getApiErrorMessage(response, "Failed to delete user");
        throw new Error(errorMsg);
      }
    } catch (error) {
      console.error("Failed to delete user:", error);
      // Fallback: remove from localStorage
      const updatedUsers = users.filter((user) => user.user_name !== userName);
      setUsers(updatedUsers);
      localStorage.setItem("faceRegistrations", JSON.stringify(updatedUsers));
      toast({
        title: "User deleted (local)",
        description: `${userName} removed from local storage.`,
      });
    }
  };

  const getCaptureCount = (user: UserData) => {
    if (typeof user.captures_count === "number") return user.captures_count;
    if (Array.isArray(user.facial_captures)) return user.facial_captures.length;
    return 0;
  };

  const getPreviewImage = (user: UserData) => {
    const backendImage = user.preview_image_data;
    if (backendImage) {
      return backendImage.startsWith("data:image/")
        ? backendImage
        : `data:image/jpeg;base64,${backendImage}`;
    }
    const fallback = user.facial_captures?.[0]?.image_data;
    if (!fallback) return null;
    return fallback.startsWith("data:image/")
      ? fallback
      : `data:image/jpeg;base64,${fallback}`;
  };

  const formatDate = (dateString: string) => {
    try {
      return new Date(dateString).toLocaleDateString();
    } catch {
      return "Unknown";
    }
  };

  const filteredUsers = users
    .filter((user) => user.user_name.toLowerCase().includes(searchTerm.toLowerCase()))
    .sort((a, b) => {
      if (sortMode === "name") return a.user_name.localeCompare(b.user_name);
      return new Date(b.registered_at).getTime() - new Date(a.registered_at).getTime();
    });

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const pagedUsers = filteredUsers.slice((page - 1) * pageSize, page * pageSize);

  if (loading) {
    return (
      <div className="min-h-screen relative overflow-hidden bg-background">
        <ThreeBackground />
        <div className="fixed inset-0 cyber-grid opacity-20 pointer-events-none" />
        <main className="relative z-10 container max-w-5xl mx-auto px-6 py-8">
          <div className="glass-panel rounded-2xl p-8 text-center">Loading users...</div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen relative overflow-hidden bg-background">
      <ThreeBackground />
      <div className="fixed inset-0 cyber-grid opacity-20 pointer-events-none" />

      <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-primary/20 blur-[120px] pointer-events-none animate-pulse-glow" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-accent/20 blur-[120px] pointer-events-none animate-pulse-glow" style={{ animationDelay: "1s" }} />

      <header className="relative z-20 px-8 py-6 flex items-center justify-between border-b border-white/5 bg-background/20 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, x: -30 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          className="flex items-center gap-4 group cursor-pointer"
          role="button"
          tabIndex={0}
          onClick={() => navigate("/")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") navigate("/");
          }}
        >
          <div className="relative p-2.5 rounded-xl bg-primary/10 border border-primary/20 group-hover:border-primary/50 transition-colors">
            <div className="absolute inset-0 bg-primary/20 rounded-xl blur-md opacity-0 group-hover:opacity-100 transition-opacity" />
            <Shield className="w-6 h-6 text-primary relative z-10" />
          </div>
          <div>
            <h1 className="font-display font-bold text-foreground text-2xl tracking-tight">
              SPOOF<span className="text-primary glow-text">GUARD</span>
            </h1>
            <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-[0.2em]">
              Admin Console
            </p>
          </div>
        </motion.div>

        <div className="flex items-center gap-6">
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, duration: 0.5 }}
            className="hidden md:flex items-center gap-4 px-4 py-2 rounded-full border border-white/5 bg-black/20 backdrop-blur-xl"
          >
            <StatusIndicator label="REG" online={registerApiOnline} />
          </motion.div>

          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate("/")}
            className="w-10 h-10 rounded-full hover:bg-white/10"
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
        </div>
      </header>

      <main className="relative z-10 container max-w-5xl mx-auto px-6 py-8">

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-6"
        >
          <Card className="glass-panel border-white/10 bg-background/40 backdrop-blur-md rounded-2xl">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-primary" />
                Legacy Admin Key (Optional)
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 md:flex-row">
              <Input
                type="password"
                value={adminApiKey}
                onChange={(e) => setAdminApiKey(e.target.value)}
                placeholder="Optional legacy x-admin-key"
                className="bg-black/40 border-white/10 h-12 rounded-xl"
              />
              <Button onClick={saveAdminKey} className="h-12 rounded-xl glow-border font-semibold hover:bg-primary/20 transition-all">
                Save Key
              </Button>
            </CardContent>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-0">
              <Input
                value={adminUserName}
                onChange={(e) => setAdminUserName(e.target.value)}
                placeholder="Admin username"
                className="bg-black/40 border-white/10 h-12 rounded-xl"
              />
              <Input
                type="password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Admin password"
                className="bg-black/40 border-white/10 h-12 rounded-xl"
              />
              <Button onClick={loginAdmin} className="h-12 rounded-xl glow-border font-semibold hover:bg-primary/20 transition-all">
                Login
              </Button>
            </CardContent>
            <CardContent className="pt-0 text-xs text-muted-foreground">
              Use username/password login as primary admin auth. Legacy key is only for backward compatibility.
            </CardContent>
          </Card>

          <div className="flex items-center gap-4">
            <div className="p-3 rounded-2xl bg-primary/10 border border-primary/20">
              <Users className="w-8 h-8 text-primary" />
            </div>
            <div>
              <h1 className="text-3xl font-display font-bold tracking-tight">User Management</h1>
              <p className="text-muted-foreground font-mono text-xs uppercase tracking-wider">
                Manage registered users and their facial data
              </p>
            </div>
          </div>

          <div className="grid gap-6">
            <Card className="glass-panel border-white/10 bg-background/40 backdrop-blur-md rounded-2xl">
              <CardHeader className="pb-4">
                <CardTitle className="flex items-center gap-2">
                  <Users className="w-5 h-5" />
                  Registered Users ({users.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="mb-4 grid grid-cols-1 md:grid-cols-3 gap-3">
                  <Input
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Search users..."
                    className="bg-black/40 border-white/10 h-10 rounded-xl md:col-span-2"
                  />
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as "name" | "recent")}
                    className="bg-black/40 border border-white/10 h-10 rounded-xl px-3 text-sm"
                  >
                    <option value="recent">Sort: Most recent</option>
                    <option value="name">Sort: Name</option>
                  </select>
                </div>
                {users.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <UserX className="w-12 h-12 mx-auto mb-4 opacity-50" />
                    <p>No users registered yet</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {pagedUsers.map((user) => (
                      <div
                        key={user.user_name}
                        className="flex items-center justify-between p-4 border border-white/10 rounded-xl bg-black/20 hover:bg-black/30 transition-colors"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 bg-primary/10 rounded-full flex items-center justify-center">
                            {getPreviewImage(user) ? (
                              <img
                                src={getPreviewImage(user) as string}
                                alt={`${user.user_name} preview`}
                                className="w-full h-full rounded-full object-cover"
                              />
                            ) : (
                              <span className="font-semibold text-primary">
                                {user.user_name.charAt(0).toUpperCase()}
                              </span>
                            )}
                          </div>
                          <div>
                            <h3 className="font-semibold">{user.user_name}</h3>
                            <p className="text-sm text-muted-foreground">
                              Registered: {formatDate(user.registered_at)}
                            </p>
                            <div className="flex gap-2 mt-1">
                              <Badge variant="secondary">
                                {getCaptureCount(user)} captures
                              </Badge>
                            </div>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-10 rounded-xl border-white/10 hover:bg-white/5"
                            onClick={() => {
                              // Show user details (could open a modal)
                              toast({
                                title: user.user_name,
                                description: `${getCaptureCount(user)} facial captures stored`,
                              });
                              setSelectedUser(user);
                            }}
                          >
                            <Eye className="w-4 h-4" />
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button variant="destructive" size="sm" className="h-10 rounded-xl hover:bg-destructive/90">
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete User</AlertDialogTitle>
                                <AlertDialogDescription>
                                  Are you sure you want to delete {user.user_name}?
                                  This will permanently remove their facial data and they will need to register again.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={() => deleteUser(user.user_name)}
                                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                >
                                  Delete
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {filteredUsers.length > pageSize && (
                  <div className="mt-4 flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      Page {page} of {totalPages}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        className="h-9 rounded-xl border-white/10"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        Prev
                      </Button>
                      <Button
                        variant="outline"
                        className="h-9 rounded-xl border-white/10"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
            {selectedUser && (
              <Card className="glass-panel border-white/10 bg-background/40 backdrop-blur-md rounded-2xl">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between">
                    <span>User Details: {selectedUser.user_name}</span>
                    <Button variant="outline" className="h-9 rounded-xl border-white/10" onClick={() => setSelectedUser(null)}>
                      Close
                    </Button>
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground space-y-1">
                  <p>Registered: {formatDate(selectedUser.registered_at)}</p>
                  <p>Captures: {getCaptureCount(selectedUser)}</p>
                </CardContent>
              </Card>
            )}
            <Card className="glass-panel border-white/10 bg-background/40 backdrop-blur-md rounded-2xl">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between">
                  <span>Audit Trail</span>
                  <Button variant="outline" className="h-9 rounded-xl border-white/10" onClick={loadAuditLogs}>
                    Refresh
                  </Button>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {auditLogs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No audit events loaded.</p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-auto pr-1">
                    {auditLogs.slice(0, 40).map((log, idx) => (
                      <div key={`${log.timestamp}-${idx}`} className="p-3 rounded-xl border border-white/10 bg-black/20 text-xs">
                        <div className="flex justify-between">
                          <span className="font-semibold">{log.user_name}</span>
                          <span>{new Date(log.timestamp).toLocaleString()}</span>
                        </div>
                        <div className="mt-1 uppercase tracking-wide text-primary">{log.event_type} • {log.status}</div>
                        <div className="mt-1 text-muted-foreground">{log.details}</div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </motion.div>
      </main>
    </div>
  );
}

function StatusIndicator({ label, online }: { label: string; online: boolean | null }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] font-mono text-muted-foreground uppercase">{label}</span>
      <div className={`w-2 h-2 rounded-full shadow-[0_0_8px_rgba(0,0,0,0.5)] ${
        online === null ? "bg-yellow-500 animate-pulse" :
        online ? "bg-success" : "bg-destructive"
      }`} />
    </div>
  );
}

export default Admin;