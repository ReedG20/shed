const { atomic, readJson } = require("./files.cjs")

// One small file: seconds per day. Changes queue so none are lost.
class Practice {
  constructor(path) {
    this.path = path
    this.queue = Promise.resolve()
  }
  read() {
    return readJson(this.path, { days: {} })
  }
  add(day, change) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw Error("Invalid day")
    const next = this.queue.then(async () => {
      const log = await this.read()
      const today = (log.days[day] ??= {
        active: 0,
        practice: 0,
        loops: 0,
        sections: {},
      })
      today.active += change.active
      today.practice += change.practice
      today.loops += change.loops
      for (const [id, s] of Object.entries(change.sections)) {
        const section = (today.sections[id] ??= { seconds: 0, loops: 0 })
        section.seconds += s.seconds
        section.loops += s.loops
      }
      await atomic(this.path, log)
      return log
    })
    this.queue = next.catch(() => {})
    return next
  }
}
module.exports = { Practice }
