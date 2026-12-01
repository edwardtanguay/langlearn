<template>
  <div class="min-h-screen flex flex-col relative pb-10">
    <Navigation />
    <main class="flex-1 pt-3 pb-8 sm:py-12 min-h-[600px]">
      <UContainer>
        <slot />
      </UContainer>
    </main>
    <Footer />

    <!-- One-time modal when an admin switched this user from Community to Private -->
    <ClientOnly>
      <div
        v-if="loggedIn && switchedToPrivateModalPending"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        role="dialog"
        aria-modal="true"
      >
        <div class="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-6 space-y-5">
          <div class="space-y-2">
            <h2 class="text-base font-bold text-gray-900 dark:text-white">
              Visibility Status Changed
            </h2>
            <p class="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
              Because of lack of activity, your status was switched from community to private. You can switch it back at any time on your profile page.
            </p>
          </div>
          <div class="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              @click="dismissSwitchedToPrivateModal(true)"
              class="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-900 dark:text-white transition-colors cursor-pointer"
            >
              Go to Profile
            </button>
            <button
              type="button"
              @click="dismissSwitchedToPrivateModal(false)"
              class="px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 dark:bg-white dark:hover:bg-gray-200 text-xs font-bold text-white dark:text-gray-900 transition-colors cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      </div>
    </ClientOnly>
  </div>
</template>

<script setup lang="ts">
const router = useRouter()
const { loggedIn, switchedToPrivateModalPending } = useCurrentUser()

const dismissSwitchedToPrivateModal = async (goToProfile: boolean) => {
  // Optimistically close modal immediately
  switchedToPrivateModalPending.value = false
  if (goToProfile) {
    router.push('/profile')
  }
  try {
    await $fetch('/api/user/profile', {
      method: 'POST',
      body: { dismissSwitchedToPrivateModal: true }
    })
  } catch (err) {
    console.error('Failed to dismiss switched-to-private modal:', err)
  }
}
</script>
