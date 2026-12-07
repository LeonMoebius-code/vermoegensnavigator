import { forwardRef } from "react";
import { RetirementEntry as CurrentEntry, type RetirementNavigation } from "../../app/presentation/retirement/retirement-entry";
import { RetirementCapital } from "../../app/presentation/retirement/retirement-capital";
import { runCustomerCapital } from "../../app/presentation/retirement/customer-plan-adapter";
import type { PremiumWorkspace } from "../../app/presentation/retirement/premium-product-configuration";

// Historical projection controls remain executable for their exact contract and
// evidence regressions. The normal Pages build uses the current capital view.
const referenceCapital = { View: RetirementCapital, calculate: runCustomerCapital };
export const RetirementEntry = forwardRef<RetirementNavigation, { workspace?: PremiumWorkspace }>((props, ref) =>
  <CurrentEntry {...props} ref={ref} referenceCapital={referenceCapital} />);
