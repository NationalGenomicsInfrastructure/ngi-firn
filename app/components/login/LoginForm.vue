<script setup lang="ts">
const { session, clear } = useUserSession()
// Kept for display after the session is dropped.
const registration = ref(session.value?.registration)
watch(() => session.value?.registration, (value) => {
  if (value) registration.value = value
})
const route = useRoute()
const { showSuccess } = useFirnToast()

// Display of success messages is disabled in this component to prevent duplicate messages
// and defer the display to the /firn page.
const { authStatusWatcher } = useAuthStatusToast({ showSuccessMessages: false })

// Stages of the registration process to render the correct UI
const stage = ref<'register-google' | 'link-github' | 'pending-approval'>('register-google')

const items = ref([
  {
    value: 'login',
    name: 'Sign in to Firn',
    _tabsTrigger: {
      leading: 'i-lucide-snowflake'
    }
  },
  {
    value: 'register',
    name: 'Register new account',
    _tabsTrigger: {
      leading: 'i-lucide-user-plus'
    }
  }
])

const activeTab = ref(items.value[0]?.value)

// Once nothing is left to do, drop the registration: the next person at a shared computer must not
// be able to link their GitHub account to it.
function dropFinishedRegistration() {
  if (stage.value === 'pending-approval' && session.value?.registration) {
    clear()
  }
}
watch(stage, dropFinishedRegistration, { flush: 'post' })
onMounted(dropFinishedRegistration)

// Clear the session by default to prevent lingering sessions, unless a step in the multi-step process is specified.
onMounted(() => {
  if (!route.query.step) {
    clear()
  }
  // reset authStatus to undefined to prevent lingering authStatus
  if (session.value?.authStatus) {
    session.value.authStatus = undefined
  }
  if (route.query.notice === 'github-unlinked') {
    nextTick(() => showSuccess('Your GitHub account has been unlinked from your Firn account.', 'GitHub account unlinked'))
  }
})

// Watch for step/state changes and update UI accordingly
watch(() => route.query.step, (newLoginStep, oldLoginStep) => {
  if (newLoginStep && newLoginStep !== oldLoginStep) {
    if (newLoginStep === 'link-github') {
      activeTab.value = 'register'
      stage.value = 'link-github'
    }
    if (newLoginStep === 'pending-approval') {
      activeTab.value = 'register'
      stage.value = 'pending-approval'
    }
  }
}, { immediate: true })

onUnmounted(() => authStatusWatcher && authStatusWatcher())
</script>

<template>
  <NTabs
    :items="items"
    :default-value="activeTab"
    :_tabs-list="{
      class: 'grid grid-cols-2 w-full border-b border-primary bg-primary-50 dark:bg-primary/10'
    }"
    :_tabs-content="{
      class: 'py-4 mx-auto w-full'
    }"
  >
    <template #content="{ item }">
      <!-- Login Tab -->
      <div
        v-if="item.value === 'login'"
        class="space-y-4"
      >
        <div class="text-center space-y-2 mb-6">
          <p class="text-muted">
            Use your existing account to access the system.
          </p>
        </div>

        <NButton
          btn="soft-primary hover:outline-primary"
          leading="i-simple-icons-google"
          label="Sign in with Google"
          class="w-full"
          size="md"
          to="/api/auth/google"
          external
        />
        <div class="flex flex-col gap-3">
          <NButton
            btn="soft-primary hover:outline-primary"
            leading="i-simple-icons-github"
            label="Sign in with GitHub"
            class="w-full"
            size="md"
            to="/api/auth/github"
            external
          />
          <DialogTokenLogin />
        </div>
      </div>

      <!-- Register Tab -->
      <div
        v-if="item.value === 'register'"
        class="space-y-6"
      >
        <!-- Step 1: Google Registration -->
        <div
          v-if="stage === 'register-google'"
          class="space-y-4"
        >
          <div class="text-center space-y-2">
            <p class="text-muted">
              Start by connecting your SciLifeLab Google account, which will become your primary access method:
            </p>
          </div>

          <NButton
            btn="soft-primary hover:outline-primary"
            leading="i-simple-icons-google"
            label="Create account with Google"
            size="md"
            class="w-full"
            to="/api/auth/google"
            external
          />
        </div>

        <!-- Step 2: GitHub Linking -->
        <div
          v-else-if="stage === 'link-github'"
          class="space-y-4"
        >
          <div class="text-center space-y-2">
            <NAvatar
              v-if="registration?.avatar"
              size="sm:3xl md:4xl lg:5xl"
              :src="registration?.avatar"
              class="border-2 border-black rounded-full"
            />
            <NAvatar
              v-else
              icon
              label="i-lucide-user-plus"
              size="sm:3xl md:4xl lg:5xl"
              class="border-2 border-black rounded-full"
            />
            <h3 class="text-lg font-semibold">
              Welcome to Firn, {{ registration?.name }}
            </h3>
            <p class="text-muted">
              Your Google account has been connected. Optionally, you can now also link your GitHub account as alternative access method or complete the registration.
            </p>
          </div>

          <NButton
            btn="soft-primary hover:outline-primary"
            leading="i-simple-icons-github"
            label="Link GitHub Account"
            size="md"
            class="w-full"
            to="/api/auth/github"
            external
          />

          <NButton
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-skip-forward"
            label="Skip GitHub setup"
            size="md"
            class="w-full"
            to="/?step=pending-approval"
          />
        </div>

        <!-- Step 3: Request Access -->
        <div
          v-else-if="stage === 'pending-approval'"
          class="space-y-4"
        >
          <div class="text-center space-y-2">
            <NAvatar
              v-if="registration?.avatar"
              size="sm:3xl md:4xl lg:5xl"
              :src="registration?.avatar"
              class="border-2 border-black rounded-full"
            />
            <NAvatar
              v-else
              icon
              label="i-lucide-user-lock"
              size="sm:3xl md:4xl lg:5xl"
              class="border-2 border-black rounded-full"
            />
            <h3 class="text-lg font-semibold">
              Your account is pending approval
            </h3>
            <p class="text-muted">
              Please wait for an administrator to approve your account.
            </p>
          </div>

          <NButton
            btn="soft-primary hover:outline-primary"
            label="Return to NGI Sweden"
            size="md"
            class="w-full"
            external
            to="https://ngisweden.scilifelab.se"
          />
        </div>
      </div>
    </template>
  </NTabs>
</template>
