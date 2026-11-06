import React from "react";
import { Activity } from "lucide-react";
export default function Logo({ small = false }: { small?: boolean }) {
  return (
    <span className={"logo " + (small ? "logo-small" : "")}>
      <span className="logo-mark">
        <Activity size={24} />
      </span>
      <span>
        приём<span className="logo-dot">.</span>
      </span>
    </span>
  );
}
