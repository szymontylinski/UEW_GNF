import { useEffect, type RefObject } from 'react'

export function useReveal(root:RefObject<HTMLElement|null>) {
  useEffect(()=>{
    const elements = [...(root.current?.querySelectorAll<HTMLElement>('[data-reveal]') ?? [])]
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    if (!elements.length || motion.matches || !('IntersectionObserver' in window)) return
    const reveal = new IntersectionObserver(entries=>{
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const section = entry.target as HTMLElement
        section.dataset.reveal='shown'
        reveal.unobserve(entry.target)
      }
    },{threshold:.12})
    for (const element of elements) {
      if (element.getBoundingClientRect().top<=innerHeight+30) continue
      element.dataset.reveal='ready'
      reveal.observe(element)
    }
    return ()=>reveal.disconnect()
  },[root])
}
