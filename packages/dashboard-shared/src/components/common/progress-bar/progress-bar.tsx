import { motion } from "motion/react"
import {
  ReducedMotionConfig,
  useMotionTokens,
} from "@animate-ui/react/utils/motion"

interface ProgressBarProps {
  /**
   * The duration of the animation in seconds.
   *
   * @default 2
   */
  duration?: number
}

export const ProgressBar = ({ duration = 2 }: ProgressBarProps) => {
  return (
    <ReducedMotionConfig>
      <ProgressBarTrack duration={duration} />
    </ReducedMotionConfig>
  )
}

const ProgressBarTrack = ({ duration }: { duration: number }) => {
  const { spring, transition } = useMotionTokens()

  return (
    <motion.div
      className="bg-ui-fg-subtle size-full origin-left"
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 0.9, transition: spring.progress }}
      exit={{
        scaleX: 1,
        transition: {
          ...transition.fade,
          duration: Math.min(duration, transition.fade.duration ?? 0),
        },
      }}
    />
  )
}
