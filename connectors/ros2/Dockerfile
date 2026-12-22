# ROS 2 Jazzy with rosbridge, turtlesim and nav2_msgs, headless: a robot to try the ROS 2 connector on.
#   docker build -t robomesh-ros2-sim connectors/ros2
#   docker run --rm -p 9090:9090 robomesh-ros2-sim
FROM ros:jazzy-ros-base
RUN apt-get update \
 && apt-get install -y --no-install-recommends ros-jazzy-rosbridge-server ros-jazzy-turtlesim ros-jazzy-nav2-msgs \
 && rm -rf /var/lib/apt/lists/*
ENV QT_QPA_PLATFORM=offscreen
# A stand-in for Nav2, for trying ROS_MODE=nav2: docker exec <container> python3 /connectors/fake_nav2.py
COPY fake_nav2.py /connectors/fake_nav2.py
EXPOSE 9090
CMD ["bash", "-c", "source /opt/ros/jazzy/setup.bash && ros2 run turtlesim turtlesim_node & source /opt/ros/jazzy/setup.bash && exec ros2 launch rosbridge_server rosbridge_websocket_launch.xml"]
