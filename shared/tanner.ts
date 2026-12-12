/** Links are navigation targets only. No model text is dispatched as a command. */
export const TANNER_LIMIT = 320;
export type Destination = "Mainframe" | "Jobs" | "Storage" | "Network" | "Building" | "Rack map"
  | "Logs" | "Deployments" | "Manual" | "DOT/OS" | "Files";
export interface Turn {
  question: string;
  answer: string;
  source: "guide" | "deepseek";
  destination: Destination;
  rack?: string;
}
export interface Conversation {
  turns: Turn[];
  available: boolean;
}
export interface DirectoryView {
  path: string;
  entries?: { path: string; folder: boolean }[];
  text?: string;
}
