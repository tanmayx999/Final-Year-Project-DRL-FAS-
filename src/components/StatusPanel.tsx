import { motion } from 'framer-motion';
import { Shield, Fingerprint, Brain, Activity, CheckCircle2, AlertCircle, Clock } from 'lucide-react';
import { LoadingSpinner } from './loading';

type StatusType = 'idle' | 'scanning' | 'processing' | 'success' | 'failed';

interface StatusPanelProps {
  status: StatusType;
  metrics?: {
    confidence: number;
    liveness: number;
    quality: number;
  };
  isVerifying?: boolean;
}

const StatusPanel = ({ status, metrics, isVerifying = false }: StatusPanelProps) => {
  const statusConfig: Record<StatusType, { icon: React.ReactNode; label: string; color: string }> = {
    idle: { icon: <Clock className="w-5 h-5" />, label: 'Awaiting Input', color: 'text-muted-foreground' },
    scanning: { icon: <Activity className="w-5 h-5 animate-pulse" />, label: 'Scanning Face', color: 'text-primary' },
    processing: { icon: <Brain className="w-5 h-5 animate-pulse" />, label: 'Processing', color: 'text-warning' },
    success: { icon: <CheckCircle2 className="w-5 h-5" />, label: 'Verified', color: 'text-success' },
    failed: { icon: <AlertCircle className="w-5 h-5" />, label: 'Verification Failed', color: 'text-destructive' },
  };

  const currentStatus = statusConfig[status];

  return (
    <div className="glass-panel p-6 space-y-6">
      {/* Main status */}
      <div className="flex items-center gap-3">
        <div className={`p-2 rounded-lg bg-secondary ${currentStatus.color}`}>
          {currentStatus.icon}
        </div>
        <div>
          <h3 className="font-display text-sm text-muted-foreground uppercase tracking-wider">
            System Status
          </h3>
          <p className={`font-d      v  isplay font-semibold ${currentStatus.color}`}>
            {currentStatus.label}
          </p>
        </div>
      </div>
      {/* Loading indicator */}
      {isVerifying && (
        <div className="flex items-center gap-3 p-3 bg-primary/10 rounded-lg">
          <LoadingSpinner size="sm" />
          <span className="text-sm text-primary font-medium">Verifying identity...</span>
        </div>
      )}
      {/* Metrics */}
      <div className="space-y-4">
        <MetricBar
          icon={<Shield className="w-4 h-4" />}
          label="Confidence"
          value={metrics?.confidence ?? 0}
          color="primary"
        />
        <MetricBar
          icon={<Fingerprint className="w-4 h-4" />}
          label="Liveness Score"
          value={metrics?.liveness ?? 0}
          color="success"
        />
        <MetricBar
          icon={<Activity className="w-4 h-4" />}
          label="Image Quality"
          value={metrics?.quality ?? 0}
          color="accent"
        />
      </div>

      {/* Analysis indicators */}
      <div className="grid grid-cols-2 gap-3">
        <AnalysisItem label="Texture Analysis" active={status === 'scanning' || status === 'processing'} />
        <AnalysisItem label="Depth Detection" active={status === 'processing'} />
        <AnalysisItem label="Motion Check" active={status === 'scanning'} />
        <AnalysisItem label="Anti-Spoof" active={status === 'processing'} />
      </div>
    </div>
  );
};

interface MetricBarProps {
  icon: React.ReactNode;
  label: string;
  value: number;
  color: 'primary' | 'success' | 'accent';
}

const MetricBar = ({ icon, label, value, color }: MetricBarProps) => {
  const colorClasses = {
    primary: 'from-primary to-primary/50',
    success: 'from-success to-success/50',
    accent: 'from-accent to-accent/50',
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 text-muted-foreground">
          {icon}
          <span className="font-display">{label}</span>
        </div>
        <span className="font-display font-semibold text-foreground">{value}%</span>
      </div>
      <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
        <motion.div
          className={`h-full bg-gradient-to-r ${colorClasses[color]} rounded-full`}
          initial={{ width: 0 }}
          animate={{ width: `${value}%` }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        />
      </div>
    </div>
  );
};

interface AnalysisItemProps {
  label: string;
  active: boolean;
}

const AnalysisItem = ({ label, active }: AnalysisItemProps) => (
  <div className={`flex items-center gap-2 p-2 rounded-lg transition-colors ${
    active ? 'bg-primary/10' : 'bg-secondary/50'
  }`}>
    <div className={`w-2 h-2 rounded-full ${
      active ? 'bg-primary animate-pulse' : 'bg-muted-foreground/30'
    }`} />
    <span className={`text-xs font-display ${
      active ? 'text-primary' : 'text-muted-foreground'
    }`}>
      {label}
    </span>
  </div>
);

export default StatusPanel;
