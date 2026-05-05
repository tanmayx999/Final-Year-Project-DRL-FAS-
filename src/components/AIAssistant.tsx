import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Send, X, Plus, MessageSquare, Loader } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_ENDPOINTS, postJsonWithFallback, getApiErrorMessage } from "@/lib/api";

interface Message {
  id: string;
  type: "user" | "assistant";
  content: string;
  timestamp: number;
}

interface AIAssistantProps {
  isOpen?: boolean;
}

const SYSTEM_PROMPT = `You are a helpful AI assistant for SpoofGuard, a biometric face recognition and liveness detection system. 
Help users with:
- Registration process guidance
- Verification troubleshooting
- Technical questions about the system
- Camera/device issues
- Privacy and security questions

Be concise, friendly, and provide step-by-step guidance when needed. Always prioritize user privacy and security.`;

export function AIAssistant({ isOpen: initialOpen = false }: AIAssistantProps) {
  const [isOpen, setIsOpen] = useState(initialOpen);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "init-0",
      type: "assistant",
      content: "Hi! 👋 I'm your SpoofGuard AI Assistant. How can I help you with registration, verification, or any technical questions?",
      timestamp: Date.now(),
    },
  ]);
  const [inputValue, setInputValue] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const sendMessage = async (text: string) => {
    if (!text.trim()) return;

    const userMessage: Message = {
      id: `user-${Date.now()}`,
      type: "user",
      content: text,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputValue("");
    setIsLoading(true);

    try {
      // Call backend API to process with OpenAI
      const { response } = await postJsonWithFallback<{ response: string }>(
        API_ENDPOINTS.aiAssistant,
        {
          message: text,
          conversation_history: messages,
        }
      );

      if (!response.ok) {
        throw new Error(await getApiErrorMessage(response, "Assistant error"));
      }

      const data = await response.json();
      const assistantMessage: Message = {
        id: `assistant-${Date.now()}`,
        type: "assistant",
        content: data.response,
        timestamp: Date.now(),
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (error) {
      console.error("AI Assistant error:", error);
      const errorMessage: Message = {
        id: `error-${Date.now()}`,
        type: "assistant",
        content: "Sorry, I encountered an error. Please try again or contact support.",
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(inputValue);
  };

  const clearChat = () => {
    setMessages([
      {
        id: "init-0",
        type: "assistant",
        content: "Hi! 👋 I'm your SpoofGuard AI Assistant. How can I help you with registration, verification, or any technical questions?",
        timestamp: Date.now(),
      },
    ]);
  };

  return (
    <motion.div
      className="fixed bottom-6 left-6 z-50"
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.8 }}
    >
      <AnimatePresence>
        {isOpen && (
          <motion.div
            className="w-96 glass-panel rounded-2xl shadow-2xl overflow-hidden flex flex-col glow-border"
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            transition={{ duration: 0.3 }}
            layout
          >
            {/* Header */}
            <div className="bg-primary/10 border-b border-primary/20 p-4 flex items-center justify-between relative overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-r from-primary/5 to-transparent pointer-events-none" />
              <div className="flex items-center gap-3 relative z-10">
                <div className="p-2 rounded-xl bg-primary/20 border border-primary/30">
                  <MessageSquare className="w-5 h-5 text-primary drop-shadow-[0_0_10px_rgba(0,255,255,0.8)]" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-sm tracking-wide text-foreground">SpoofGuard AI</h3>
                  <p className="text-xs text-primary/80 font-mono">System Online</p>
                </div>
              </div>
              <div className="flex gap-2 relative z-10">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={clearChat}
                  className="h-8 w-8 p-0 rounded-full hover:bg-white/10 text-muted-foreground hover:text-white"
                  title="Clear chat"
                >
                  <Plus className="w-4 h-4 rotate-45" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsOpen(false)}
                  className="h-8 w-8 p-0 rounded-full hover:bg-destructive/20 hover:text-destructive text-muted-foreground transition-colors"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* Messages Area */}
            <div className="h-96 overflow-y-auto space-y-4 p-5 bg-black/40">
              {messages.map((message) => (
                <motion.div
                  key={message.id}
                  className={`flex ${message.type === "user" ? "justify-end" : "justify-start"}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  <div
                    className={`max-w-[85%] px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-lg backdrop-blur-md ${
                      message.type === "user"
                        ? "bg-primary/20 text-white border border-primary/30 rounded-br-sm"
                        : "bg-white/5 text-gray-200 border border-white/10 rounded-bl-sm"
                    }`}
                  >
                    {message.content}
                  </div>
                </motion.div>
              ))}

              {isLoading && (
                <motion.div
                  className="flex items-center gap-3 text-primary/70 bg-primary/5 border border-primary/10 rounded-2xl rounded-bl-sm px-4 py-3 max-w-[85%] w-fit"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                >
                  <Loader className="w-4 h-4 animate-spin" />
                  <span className="text-xs font-mono tracking-widest uppercase">Processing</span>
                </motion.div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <form
              onSubmit={handleSubmit}
              className="border-t border-white/10 p-4 bg-black/60 flex gap-3 relative"
            >
              <div className="absolute inset-0 bg-gradient-to-t from-primary/5 to-transparent pointer-events-none" />
              <Input
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Ask me anything..."
                disabled={isLoading}
                className="bg-white/5 border-white/10 text-sm h-12 rounded-xl focus-visible:ring-primary/50 relative z-10"
              />
              <Button
                type="submit"
                disabled={isLoading || !inputValue.trim()}
                className="h-12 w-12 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 hover:scale-105 transition-all shadow-[0_0_15px_rgba(0,255,255,0.4)] relative z-10 flex-shrink-0 p-0"
              >
                <Send className="w-5 h-5 ml-1" />
              </Button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Chat Toggle Button */}
      {!isOpen && (
        <motion.button
          onClick={() => setIsOpen(true)}
          className="w-16 h-16 rounded-full bg-primary/20 backdrop-blur-xl shadow-[0_0_30px_rgba(0,255,255,0.3)] hover:shadow-[0_0_40px_rgba(0,255,255,0.5)] transition-all flex items-center justify-center border border-primary/50 group relative"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
        >
          <div className="absolute inset-0 rounded-full bg-primary/20 blur-md group-hover:bg-primary/40 transition-colors" />
          <MessageSquare className="w-7 h-7 text-primary drop-shadow-[0_0_8px_rgba(0,255,255,0.8)] relative z-10 group-hover:scale-110 transition-transform" />
        </motion.button>
      )}
    </motion.div>
  );
}
