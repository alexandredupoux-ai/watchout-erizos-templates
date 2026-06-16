export type TimelineLike = { id: string; name: string }

export const getTimelineBaseName = (timelineName: string): string => {
  const separatorIndex = timelineName.indexOf('|')
  return separatorIndex === -1 ? timelineName.trim() : timelineName.slice(0, separatorIndex).trim()
}

export const splitTimelineName = (timelineName: string) => {
  const separatorIndex = timelineName.indexOf('|')
  if (separatorIndex === -1) {
    return { base: timelineName.trim(), variant: '' }
  }
  return {
    base: timelineName.slice(0, separatorIndex).trim(),
    variant: timelineName.slice(separatorIndex + 1).trim().toUpperCase(),
  }
}

export const isGroupedTimeline = (timeline: TimelineLike, allTimelines: TimelineLike[]): boolean => {
  if (timeline.name.includes('|')) {
    return true
  }
  const base = getTimelineBaseName(timeline.name)
  return allTimelines.some(
    (other) => other.id !== timeline.id && getTimelineBaseName(other.name) === base,
  )
}

export const getFamilyTimelineIds = (timelineId: string, allTimelines: TimelineLike[]): string[] => {
  const timeline = allTimelines.find((item) => item.id === timelineId)
  if (!timeline) {
    return [timelineId]
  }
  if (!isGroupedTimeline(timeline, allTimelines)) {
    return [timelineId]
  }
  const base = getTimelineBaseName(timeline.name)
  return allTimelines.filter((item) => getTimelineBaseName(item.name) === base).map((item) => item.id)
}
