import { ReactNode } from "react";
import { clx } from "@medusajs/ui";
import { motion } from "motion/react";
import {
  ReducedMotionConfig,
  useMotionTokens,
} from "@animate-ui/react/utils/motion";

type WizardStepProps = {
  active: boolean;
  children: ReactNode;
};

export const WizardStep = ({ active, children }: WizardStepProps) => {
  return (
    <ReducedMotionConfig>
      <WizardStepContent active={active}>{children}</WizardStepContent>
    </ReducedMotionConfig>
  );
};

const WizardStepContent = ({ active, children }: WizardStepProps) => {
  const { blur, transition } = useMotionTokens();

  const stepVariants = {
    initial: { opacity: 0, y: 12, filter: blur.disclosure },
    animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  };

  return (
    <motion.div
      variants={stepVariants}
      initial="initial"
      animate={active ? "animate" : "initial"}
      transition={transition.reveal}
      className={clx("flex-col", active ? "flex" : "hidden")}
    >
      {children}
    </motion.div>
  );
};
