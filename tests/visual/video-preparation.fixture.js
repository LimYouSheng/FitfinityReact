export { exerciseVideoCaption, exerciseVideoCaptionLines, exerciseVideoFileValidation, exerciseVideoValidation } from '../../src/features/sessions/exerciseVideo.js'
const state = new URLSearchParams(location.search).get('state')
const hold = () => new Promise(() => {})
export async function readVideoDuration() {
 if (state === 'metadata') return hold()
 if (state === 'metadata-error') throw new Error('The video could not be read.')
 return state === 'too-long' ? 75 : 1
}
export async function prepareExerciseVideo(file, captions, progress) {
 if (state === 'preparing') { progress(46); return hold() }
 if (['original', 'oversized'].includes(state)) throw new Error('Synthetic conversion failure')
 return {blob:file, duration:1, audioIncluded:false}
}
