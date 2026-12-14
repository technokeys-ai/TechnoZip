use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Instant;
use tauri::{AppHandle, Emitter};

use crate::models::ProgressEvent;

#[derive(Clone)]
pub struct CancelToken {
    flag: Arc<AtomicBool>,
}

impl CancelToken {
    pub fn new() -> Self {
        Self {
            flag: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn cancel(&self) {
        self.flag.store(true, Ordering::SeqCst);
    }

    pub fn reset(&self) {
        self.flag.store(false, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }
}

pub struct ProgressReporter {
    app: AppHandle,
    task_id: String,
    operation: String,
    total_bytes: u64,
    started: Instant,
    last_emit: Instant,
}

impl ProgressReporter {
    pub fn new(app: AppHandle, task_id: String, operation: &str, total_bytes: u64) -> Self {
        let now = Instant::now();
        Self {
            app,
            task_id,
            operation: operation.to_string(),
            total_bytes,
            started: now,
            last_emit: now,
        }
    }

    pub fn update(&mut self, bytes_processed: u64, current_file: &str, force: bool) {
        if !force && self.last_emit.elapsed().as_millis() < 60 {
            return;
        }
        self.last_emit = Instant::now();
        let elapsed = self.started.elapsed().as_secs_f64().max(0.001);
        let speed_mbps = (bytes_processed as f64 / (1024.0 * 1024.0)) / elapsed;
        let percent = if self.total_bytes > 0 {
            ((bytes_processed as f64 / self.total_bytes as f64) * 100.0).min(99.9)
        } else {
            0.0
        };
        let remaining = self.total_bytes.saturating_sub(bytes_processed) as f64;
        let bytes_per_sec = (bytes_processed as f64 / elapsed).max(1.0);
        let eta_seconds = if bytes_processed > 0 {
            remaining / bytes_per_sec
        } else {
            0.0
        };

        let evt = ProgressEvent {
            task_id: self.task_id.clone(),
            operation: self.operation.clone(),
            current_file: current_file.to_string(),
            bytes_processed,
            total_bytes: self.total_bytes,
            percent,
            speed_mbps,
            eta_seconds,
            done: false,
            cancelled: false,
        };
        let _ = self.app.emit("technozip://progress", evt);
    }

    pub fn finish(&self, bytes_processed: u64, cancelled: bool) {
        let elapsed = self.started.elapsed().as_secs_f64().max(0.001);
        let speed_mbps = (bytes_processed as f64 / (1024.0 * 1024.0)) / elapsed;
        let evt = ProgressEvent {
            task_id: self.task_id.clone(),
            operation: self.operation.clone(),
            current_file: String::new(),
            bytes_processed,
            total_bytes: self.total_bytes.max(bytes_processed),
            percent: if cancelled { 0.0 } else { 100.0 },
            speed_mbps,
            eta_seconds: 0.0,
            done: true,
            cancelled,
        };
        let _ = self.app.emit("technozip://progress", evt);
    }
}
