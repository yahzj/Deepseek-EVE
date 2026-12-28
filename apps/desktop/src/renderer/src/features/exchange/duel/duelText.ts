import { tr } from '../../../i18n/locale'

export const D = {
  get title() {
    return tr('ui.exchangeDuel.001')
  },
  get guide() {
    return tr('ui.exchangeDuel.002')
  },
  get report() {
    return tr('ui.exchangeDuel.003')
  },
  get archive() {
    return tr('ui.exchangeDuel.004')
  },
  get bot() {
    return tr('ui.exchangeDuel.005')
  },
  get openBot() {
    return tr('ui.exchangeDuel.006')
  },
  get close() {
    return tr('ui.exchangeDuel.007')
  },
  get ok() {
    return tr('ui.exchangeDuel.008')
  },
  get back() {
    return tr('ui.exchangeDuel.009')
  },
  get cancel() {
    return tr('ui.exchangeDuel.010')
  },
  get refresh() {
    return tr('ui.exchangeDuel.011')
  },
  get refreshing() {
    return tr('ui.exchangeDuel.012')
  },
  get offline() {
    return tr('ui.exchangeDuel.013')
  },
  get unsupported() {
    return tr('ui.exchangeDuel.014')
  },
  get noCode() {
    return tr('ui.exchangeDuel.015')
  },
  get stock() {
    return tr('ui.exchangeDuel.016')
  },
  get stake() {
    return tr('ui.exchangeDuel.017')
  },
  shares: (p1: number | string) => tr('ui.exchangeDuel.018', { p1 }),
  get owned() {
    return tr('ui.exchangeDuel.019')
  },
  get available() {
    return tr('ui.exchangeDuel.020')
  },
  get locked() {
    return tr('ui.exchangeDuel.021')
  },
  get minusQty() {
    return tr('ui.exchangeDuel.022')
  },
  get moreQty() {
    return tr('ui.exchangeDuel.023')
  },
  get earn() {
    return tr('ui.exchangeDuel.024')
  },
  get risk() {
    return tr('ui.exchangeDuel.025')
  },
  get tie() {
    return tr('ui.exchangeDuel.026')
  },
  get sharesLabel() { return tr('ui.stockQuickBuy.012') },
  get needWhole() { return tr('ui.stockQuickBuy.007') },
  get smallEntry() { return tr('ui.stockQuickBuy.008') },
  get emptyHint() {
    return tr('ui.exchangeDuel.029')
  },
  get noCash() {
    return tr('ui.exchangeDuel.030')
  },
  get buy() {
    return tr('ui.exchangeDuel.031')
  },
  get waitBuy() {
    return tr('ui.exchangeDuel.032')
  },
  get checkBuy() {
    return tr('ui.exchangeDuel.033')
  },
  get noFree() {
    return tr('ui.exchangeDuel.034')
  },
  get checkHold() {
    return tr('ui.exchangeDuel.035')
  },
  get guest() {
    return tr('ui.exchangeDuel.036')
  },
  get login() {
    return tr('ui.exchangeDuel.037')
  },
  get ipo() {
    return tr('ui.exchangeDuel.038')
  },
  get toIpo() {
    return tr('ui.exchangeDuel.039')
  },
  bidUntil: (p1: string, p2: string, p3: string) => tr('ui.exchangeDuel.274', { p1, p2, p3 }),
  fullOffer: (p1: string) => tr('ui.exchangeDuel.275', { p1 }),
  tryInsider: (p1: string) => tr('ui.exchangeDuel.276', { p1 }),
  get viewIpo() {
    return tr('ui.exchangeDuel.273')
  },
  bidOpen: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.272', { p1, p2 }),
  get failedIpo() {
    return tr('ui.exchangeDuel.040')
  },
  get checkMarket() {
    return tr('ui.exchangeDuel.041')
  },
  get halted() {
    return tr('ui.exchangeDuel.042')
  },
  qtyError: (p1: number | string) => tr('ui.exchangeDuel.043', { p1 }),
  notEnough: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.044', { p1, p2 }),
  get match() {
    return tr('ui.exchangeDuel.045')
  },
  get matching() {
    return tr('ui.exchangeDuel.046')
  },
  get matchRule() {
    return tr('ui.exchangeDuel.047')
  },
  get matchAI() {
    return tr('ui.exchangeDuel.048')
  },
  aiIn: (p1: number | string) => tr('ui.exchangeDuel.049', { p1 }),
  queueElapsed: (p1: number | string) => tr('ui.exchangeDuel.050', { p1 }),
  get cancelQueue() {
    return tr('ui.exchangeDuel.051')
  },
  get waitHint() {
    return tr('ui.exchangeDuel.052')
  },
  get confirmMatch() {
    return tr('ui.exchangeDuel.054')
  },
  confirmStake: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.055', { p1, p2 }),
  confirmRisk: (p1: number | string, p2: number | string, p3: number | string) =>
    tr('ui.exchangeDuel.056', { p1, p2, p3 }),
  get confirmLock() {
    return tr('ui.exchangeDuel.057')
  },
  get join() {
    return tr('ui.exchangeDuel.058')
  },
  get queued() {
    return tr('ui.exchangeDuel.059')
  },
  get cancelled() {
    return tr('ui.exchangeDuel.060')
  },
  get sending() {
    return tr('ui.exchangeDuel.061')
  },
  get missingData() {
    return tr('ui.exchangeDuel.062')
  },
  get botActive() {
    return tr('ui.exchangeDuel.063')
  },
  get botHint() {
    return tr('ui.exchangeDuel.064')
  },
  get board() {
    return tr('ui.exchangeDuel.065')
  },
  get seatDock() {
    return tr('ui.exchangeDuel.067')
  },
  get seatLab() {
    return tr('ui.exchangeDuel.068')
  },
  get seatTrade() {
    return tr('ui.exchangeDuel.069')
  },
  get insider() {
    return tr('ui.exchangeDuel.070')
  },
  get put() {
    return tr('ui.exchangeDuel.071')
  },
  get sent() {
    return tr('ui.exchangeDuel.072')
  },
  add: (p1: number | string) => tr('ui.exchangeDuel.073', { p1 }),
  remove: (p1: number | string) => tr('ui.exchangeDuel.074', { p1 }),
  send: (p1: number | string) => tr('ui.exchangeDuel.075', { p1 }),
  count: (p1: number | string) => tr('ui.exchangeDuel.076', { p1 }),
  left: (p1: number | string) => tr('ui.exchangeDuel.077', { p1 }),
  get ready() {
    return tr('ui.exchangeDuel.078')
  },
  get clear() {
    return tr('ui.exchangeDuel.079')
  },
  get rule() {
    return tr('ui.exchangeDuel.080')
  },
  needVotes: (p1: number | string) => tr('ui.exchangeDuel.081', { p1 }),
  get voteHint() {
    return tr('ui.exchangeDuel.082')
  },
  get preset() {
    return tr('ui.exchangeDuel.083')
  },
  summary: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.085', { p1, p2 }),
  get seal() {
    return tr('ui.exchangeDuel.088')
  },
  get human() {
    return tr('ui.exchangeDuel.091')
  },
  get robot() {
    return tr('ui.exchangeDuel.092')
  },
  get ai() {
    return tr('ui.exchangeDuel.093')
  },
  get won() {
    return tr('ui.exchangeDuel.094')
  },
  get lost() {
    return tr('ui.exchangeDuel.095')
  },
  get draw() {
    return tr('ui.exchangeDuel.096')
  },
  get unclaimed() {
    return tr('ui.exchangeDuel.097')
  },
  get mine() {
    return tr('ui.exchangeDuel.098')
  },
  get theirs() {
    return tr('ui.exchangeDuel.099')
  },
  get reportEmpty() {
    return tr('ui.exchangeDuel.100')
  },
  get reportHint() {
    return tr('ui.exchangeDuel.101')
  },
  get reportRecent() {
    return tr('ui.exchangeDuel.102')
  },
  reportLimit: (p1: number | string) => tr('ui.exchangeDuel.103', { p1 }),
  get reportOpen() {
    return tr('ui.exchangeDuel.104')
  },
  get reportDetail() {
    return tr('ui.exchangeDuel.105')
  },
  get reveal() {
    return tr('ui.exchangeDuel.270')
  },
  revealing: (p1: number) => tr('ui.exchangeDuel.271', { p1 }),
  winQty: (p1: number | string) => tr('ui.exchangeDuel.107', { p1 }),
  loseQty: (p1: number | string) => tr('ui.exchangeDuel.108', { p1 }),
  get drawQty() {
    return tr('ui.exchangeDuel.109')
  },
  record: (p1: number | string, p2: number | string, p3: number | string) =>
    tr('ui.exchangeDuel.110', { p1, p2, p3 }),
  score: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.112', { p1, p2 }),
  duelSummary: (p1: number | string, p2: number | string, p3: number | string) =>
    tr('ui.exchangeDuel.113', { p1, p2, p3 }),
  tiebreakMine: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.114', { p1, p2 }),
  tiebreakTheirs: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.115', { p1, p2 }),
  both: (p1: number | string) => tr('ui.exchangeDuel.116', { p1 }),
  none: (p1: number | string) => tr('ui.exchangeDuel.117', { p1 }),
  plainWin: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.118', { p1, p2 }),
  plainLose: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.119', { p1, p2 }),
  get plainDraw() {
    return tr('ui.exchangeDuel.120')
  },
  swing: (p1: number | string) => tr('ui.exchangeDuel.122', { p1 }),
  saveDraw: (p1: number | string) => tr('ui.exchangeDuel.123', { p1 }),
  get normal() {
    return tr('ui.exchangeDuel.128')
  },
  get auto() {
    return tr('ui.exchangeDuel.129')
  },
  get teach1() {
    return tr('ui.exchangeDuel.131')
  },
  get tip1() {
    return tr('ui.exchangeDuel.132')
  },
  get teach2() {
    return tr('ui.exchangeDuel.133')
  },
  get tip2() {
    return tr('ui.exchangeDuel.134')
  },
  get teach3() {
    return tr('ui.exchangeDuel.135')
  },
  get tip3() {
    return tr('ui.exchangeDuel.136')
  },
  get teach4() {
    return tr('ui.exchangeDuel.137')
  },
  get tip4() {
    return tr('ui.exchangeDuel.138')
  },
  get teach5() {
    return tr('ui.exchangeDuel.139')
  },
  get tip5() {
    return tr('ui.exchangeDuel.140')
  },
  get teach6() {
    return tr('ui.exchangeDuel.141')
  },
  get tip6() {
    return tr('ui.exchangeDuel.142')
  },
  get botIntro() {
    return tr('ui.exchangeDuel.143')
  },
  get botRivals() {
    return tr('ui.exchangeDuel.144')
  },
  get mainLayout() {
    return tr('ui.exchangeDuel.145')
  },
  get altHint() {
    return tr('ui.exchangeDuel.147')
  },
  get limits() {
    return tr('ui.exchangeDuel.148')
  },
  get stopHint() {
    return tr('ui.exchangeDuel.149')
  },
  get total() {
    return tr('ui.exchangeDuel.150')
  },
  get totalTip() {
    return tr('ui.exchangeDuel.151')
  },
  get balance() {
    return tr('ui.exchangeDuel.152')
  },
  get balanceTip() {
    return tr('ui.exchangeDuel.153')
  },
  get dd() {
    return tr('ui.exchangeDuel.154')
  },
  get ddTip() {
    return tr('ui.exchangeDuel.155')
  },
  get streak() {
    return tr('ui.exchangeDuel.156')
  },
  get streakTip() {
    return tr('ui.exchangeDuel.157')
  },
  get rounds() {
    return tr('ui.exchangeDuel.158')
  },
  get roundsTip() {
    return tr('ui.exchangeDuel.159')
  },
  get roundUnit() {
    return tr('ui.exchangeDuel.160')
  },
  get shareUnit() {
    return tr('ui.exchangeDuel.161')
  },
  get limitsError() {
    return tr('ui.exchangeDuel.162')
  },
  get limitLow() {
    return tr('ui.exchangeDuel.163')
  },
  get altError() {
    return tr('ui.exchangeDuel.164')
  },
  get start() {
    return tr('ui.exchangeDuel.165')
  },
  get stop() {
    return tr('ui.exchangeDuel.166')
  },
  get stopping() {
    return tr('ui.exchangeDuel.167')
  },
  get botStopped() {
    return tr('ui.exchangeDuel.168')
  },
  get botReady() {
    return tr('ui.exchangeDuel.170')
  },
  get botStarted() {
    return tr('ui.exchangeDuel.171')
  },
  get stopDone() {
    return tr('ui.exchangeDuel.172')
  },
  get botConfirm() {
    return tr('ui.exchangeDuel.173')
  },
  botRisk: (p1: number | string) => tr('ui.exchangeDuel.174', { p1 }),
  get stopNote() {
    return tr('ui.exchangeDuel.175')
  },
  get botTips() {
    return tr('ui.exchangeDuel.176')
  },
  get botStats() {
    return tr('ui.exchangeDuel.177')
  },
  get lastRun() {
    return tr('ui.exchangeDuel.178')
  },
  runSince: (p1: number | string) => tr('ui.exchangeDuel.179', { p1 }),
  get botCTA() {
    return tr('ui.exchangeDuel.181')
  },
  get stopCTA() {
    return tr('ui.exchangeDuel.182')
  },
  get botNoResults() {
    return tr('ui.exchangeDuel.183')
  },
  next: (p1: number | string) => tr('ui.exchangeDuel.184', { p1 }),
  get waitingManual() {
    return tr('ui.exchangeDuel.185')
  },
  streakCount: (p1: number | string) => tr('ui.exchangeDuel.186', { p1 }),
  lossValue: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.187', { p1, p2 }),
  get runRules() {
    return tr('ui.exchangeDuel.189')
  },
  stepCounter: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.190', { p1, p2 }),
  get prev() {
    return tr('ui.exchangeDuel.191')
  },
  get forward() {
    return tr('ui.exchangeDuel.192')
  },
  get newResult() {
    return tr('ui.exchangeDuel.193')
  },
  get noChanges() {
    return tr('ui.exchangeDuel.201')
  },
  get cancelPending() {
    return tr('ui.exchangeDuel.204')
  },
  allIn: (p1: number | string) => tr('ui.exchangeDuel.205', { p1 }),
  assigned: (p1: number | string) => tr('ui.exchangeDuel.206', { p1 }),
  get noAccess() {
    return tr('ui.exchangeDuel.207')
  },
  get relogin() {
    return tr('ui.exchangeDuel.208')
  },
  get limitExample() {
    return tr('ui.exchangeDuel.210')
  },
  opponentMove: (p1: number | string) => tr('ui.exchangeDuel.211', { p1 }),
  get queueCancel() {
    return tr('ui.exchangeDuel.215')
  },
  queueRefund: (p1: number | string) => tr('ui.exchangeDuel.216', { p1 }),
  get stockGroup() {
    return tr('ui.exchangeDuel.218')
  },
  get queuedBadge() {
    return tr('ui.exchangeDuel.222')
  },
  get botReports() {
    return tr('ui.exchangeDuel.224')
  },
  get limitWarn() {
    return tr('ui.exchangeDuel.226')
  },
  get unknown() {
    return tr('ui.exchangeDuel.227')
  },
  switchQty: (p1: number | string) => tr('ui.exchangeDuel.228', { p1 }),
  get turn() {
    return tr('ui.exchangeDuel.232')
  },
  get retrySame() {
    return tr('ui.exchangeDuel.234')
  },
  get switchRule() {
    return tr('ui.exchangeDuel.236')
  },
  get alternateEven() {
    return tr('ui.exchangeDuel.237')
  },
  get alternateLose() {
    return tr('ui.exchangeDuel.238')
  },
  get altEvenNote() {
    return tr('ui.exchangeDuel.239')
  },
  get botHold() {
    return tr('ui.exchangeDuel.241')
  },
  get fromPeak() {
    return tr('ui.exchangeDuel.244')
  },
  botWon: (p1: number | string) => tr('ui.exchangeDuel.252', { p1 }),
  botLost: (p1: number | string) => tr('ui.exchangeDuel.253', { p1 }),
  get applyBot() {
    return tr('ui.exchangeDuel.254')
  },
  get altBoard() {
    return tr('ui.exchangeDuel.255')
  },
  get completeLayout() {
    return tr('ui.exchangeDuel.257')
  },
  recapName: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.260', { p1, p2 }),
  get recapNet() {
    return tr('ui.exchangeDuel.261')
  },
  get recapSmall() {
    return tr('ui.exchangeDuel.262')
  },
  recapBig: (p1: number | string, p2: number | string, p3: number | string) =>
    tr('ui.exchangeDuel.263', { p1, p2, p3 }),
  get recapSame() {
    return tr('ui.exchangeDuel.264')
  },
  recapPositions: (p1: number | string, p2: number | string, p3: number | string) =>
    tr('ui.exchangeDuel.265', { p1, p2, p3 }),
  recapReplay: (p1: number | string) => tr('ui.exchangeDuel.266', { p1 }),
  get recapWhatIf() {
    return tr('ui.exchangeDuel.267')
  },
  recapCount: (p1: number | string) => tr('ui.exchangeDuel.268', { p1 }),
  get recapNote() {
    return tr('ui.exchangeDuel.269')
  },
  wizardStep: (p1: number | string, p2: number | string) => tr('ui.exchangeDuel.315', { p1, p2 }),
  get stepStake() {
    return tr('ui.exchangeDuel.316')
  },
  get stakeLead() {
    return tr('ui.exchangeDuel.317')
  },
  get stepMain() {
    return tr('ui.exchangeDuel.318')
  },
  get layoutLead() {
    return tr('ui.exchangeDuel.319')
  },
  get stepSpare() {
    return tr('ui.exchangeDuel.255')
  },
  get spareQuestion() {
    return tr('ui.exchangeDuel.320')
  },
  get spareLead() {
    return tr('ui.exchangeDuel.321')
  },
  get whenSwitch() {
    return tr('ui.exchangeDuel.322')
  },
  get switchLose() {
    return tr('ui.exchangeDuel.323')
  },
  get switchEven() {
    return tr('ui.exchangeDuel.324')
  },
  get altLoseLead() {
    return tr('ui.exchangeDuel.325')
  },
  get altEvenLead() {
    return tr('ui.exchangeDuel.326')
  },
  get stepLimits() {
    return tr('ui.exchangeDuel.327')
  },
  get limitsLead() {
    return tr('ui.exchangeDuel.328')
  },
  get limitPresets() {
    return tr('ui.exchangeDuel.329')
  },
  get presetCalm() {
    return tr('ui.exchangeDuel.330')
  },
  get presetNormal() {
    return tr('ui.exchangeDuel.331')
  },
  get presetLong() {
    return tr('ui.exchangeDuel.332')
  },
  get setupSummary() {
    return tr('ui.exchangeDuel.333')
  },
  perRound: (p1: number | string) => tr('ui.exchangeDuel.334', { p1 }),
  maxLoss: (p1: number | string) => tr('ui.exchangeDuel.335', { p1 }),
  maxRounds: (p1: number | string) => tr('ui.exchangeDuel.336', { p1 }),
  get checkStart() {
    return tr('ui.exchangeDuel.337')
  },
  maxCanLose: (p1: number | string) => tr('ui.exchangeDuel.338', { p1 }),
  limitLeft: (p1: number | string) => tr('ui.exchangeDuel.339', { p1 }),
  get limitReached() {
    return tr('ui.exchangeDuel.340')
  },
  get nextGame() {
    return tr('ui.exchangeDuel.341')
  },
  get readyNext() {
    return tr('ui.exchangeDuel.342')
  },
  roundsDone: (p1: number | string) => tr('ui.exchangeDuel.343', { p1 }),
  get runNote() {
    return tr('ui.exchangeDuel.344')
  },
  get runEnded() {
    return tr('ui.exchangeDuel.345')
  },
  get stakeFrozenNote() {
    return tr('ui.exchangeDuel.346')
  },
  get pickStake() {
    return tr('ui.exchangeDuel.347')
  },
  needVotesLeft: (p1: number | string) => tr('ui.exchangeDuel.348', { p1 }),
  get spareNeedVotes() {
    return tr('ui.exchangeDuel.349')
  },
  get spareSame() {
    return tr('ui.exchangeDuel.350')
  },
  get noLimit() {
    return tr('ui.exchangeDuel.351')
  },
  get limitOverStake() {
    return tr('ui.exchangeDuel.352')
  },
  get limitInvalid() {
    return tr('ui.exchangeDuel.353')
  },
  get wizardIntro() {
    return tr('ui.exchangeDuel.354')
  },
  get autoNext() {
    return tr('ui.exchangeDuel.355')
  },
  get autoNextFive() {
    return tr('ui.exchangeDuel.356')
  },
  autoNextLeft: (p1: number | string) => tr('ui.exchangeDuel.357', { p1 }),
}
