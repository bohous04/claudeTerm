import { TitleBar } from './components/layout/TitleBar'
import { ActivityBar } from './components/layout/ActivityBar'
import { Sidebar } from './components/layout/Sidebar'
import { StatusBar } from './components/layout/StatusBar'
import { DockLayout } from './components/dock/DockLayout'
import './App.css'

export function App() {
  return (
    <div className="app">
      <TitleBar />
      <div className="app-body">
        <ActivityBar />
        <Sidebar />
        <div className="main-content">
          <div className="main-content-area">
            <DockLayout />
          </div>
        </div>
      </div>
      <StatusBar />
    </div>
  )
}
