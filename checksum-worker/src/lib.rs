use napi::{
    Env, Result, Task,
    bindgen_prelude::{AsyncTask, Buffer},
};
use napi_derive::napi;
use sha1::{Digest, Sha1};
use std::{fs::File, io::Read};

pub struct Checksum(String);

impl Task for Checksum {
    type Output = [u8; 20];
    type JsValue = Buffer;

    fn compute(&mut self) -> Result<Self::Output> {
        let mut file = File::open(&self.0)?;
        let mut hash = Sha1::new();
        let mut buffer = vec![0; 256 * 1024];
        loop {
            match file.read(&mut buffer) {
                Ok(0) => return Ok(hash.finalize().into()),
                Ok(n) => hash.update(&buffer[..n]),
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(error) => return Err(error.into()),
            }
        }
    }

    fn resolve(&mut self, _: Env, output: Self::Output) -> Result<Buffer> {
        Ok(output.to_vec().into())
    }
}

#[napi]
pub fn hash_file(path: String) -> AsyncTask<Checksum> {
    AsyncTask::new(Checksum(path))
}
